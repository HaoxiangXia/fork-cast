package engine

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"math/rand/v2"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/HaoxiangXia/fork-cast/server/internal/config"
	"github.com/HaoxiangXia/fork-cast/server/internal/netguard"
	"github.com/google/uuid"
)

type VerdictType string

const (
	VerdictDecisivePick VerdictType = "decisive_pick"
	VerdictDilemmaDuel  VerdictType = "dilemma_duel"
	VerdictSoftPick     VerdictType = "soft_pick"
	VerdictImpasse      VerdictType = "impasse"
	VerdictIndifference VerdictType = "indifference"
)

type HistoryEntry struct {
	ID          string `json:"id"`
	Timestamp   string `json:"timestamp"`
	Candidate   string `json:"candidate"`
	VerdictType string `json:"verdict_type"`
	Craving     string `json:"craving"`
}

type Input struct {
	Craving            string
	Exclusions         []string
	Candidates         []string
	RecentHistory      []HistoryEntry
	APIKey             string
	BaseURL            string
	Model              string
	HasBYOK            bool
	HistoryWindowHours int
}

type Output struct {
	Verdict        VerdictType        `json:"verdict"`
	Primary        *string            `json:"primary"`
	Alternatives   []string           `json:"alternatives"`
	Message        string             `json:"message"`
	Probabilities  map[string]float64 `json:"probabilities"`
	Confidence     float64            `json:"confidence"`
	IsAchievable   float64            `json:"is_achievable"`
	IsIndifferent  float64            `json:"is_indifferent"`
	AutoLogged     bool               `json:"auto_logged"`
	HistoryEntryID *string            `json:"history_entry_id,omitempty"`
	HistoryEntry   *HistoryEntry      `json:"history_entry,omitempty"`
	Model          string             `json:"model"`
	QuotaRemaining *int               `json:"quota_remaining"`
	QuotaLimit     *int               `json:"quota_limit"`
	UsedModelCall  bool               `json:"-"`
}

// UpstreamError represents a typed failure calling the upstream model API or config.
type UpstreamError struct {
	Status  int
	Message string
	Err     error
}

func (e *UpstreamError) Error() string {
	return e.Message
}

func (e *UpstreamError) Unwrap() error {
	return e.Err
}

type Engine struct {
	cfg        config.Config
	httpClient *http.Client
}

func New(cfg config.Config, httpClient *http.Client) *Engine {
	if httpClient == nil {
		httpClient = netguard.NewSafeHTTPClient(time.Duration(cfg.UpstreamTimeoutS) * time.Second)
	}
	return &Engine{
		cfg:        cfg,
		httpClient: httpClient,
	}
}

func strPtr(s string) *string { return &s }

func BuildStateContext(now time.Time, craving string, recentHistory []HistoryEntry, exclusions []string) string {
	local := now.In(time.FixedZone("CST", 8*3600))
	weekdays := []string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}
	parts := []string{
		fmt.Sprintf("【当前就餐时间】：%s %s", weekdays[local.Weekday()], local.Format("15:04")),
	}
	if len(recentHistory) > 0 {
		start := 0
		if len(recentHistory) > 5 {
			start = len(recentHistory) - 5
		}
		items := make([]string, 0, len(recentHistory)-start)
		for _, h := range recentHistory[start:] {
			ts := h.Timestamp
			if len(ts) >= 16 {
				ts = strings.Replace(ts[:16], "T", " ", 1)
			}
			items = append(items, fmt.Sprintf("%s (于 %s)", h.Candidate, ts))
		}
		parts = append(parts, fmt.Sprintf(
			"【防腻降权窗口记录】：%s。特别约束：在防腻窗口内出现频次越高的品类，必须施加越严格的累加衰减降权；单次出现的品类施加常规避让，优先推荐窗口内未曾食用的品类。",
			strings.Join(items, "；"),
		))
	} else {
		parts = append(parts, "【防腻降权窗口记录】：防腻窗口内暂无就餐记录。")
	}
	if len(exclusions) > 0 {
		parts = append(parts, fmt.Sprintf("【临时排除名单】：用户明确要求本次绝对排除以下选项：%s。", strings.Join(exclusions, "、")))
	}
	parts = append(parts, fmt.Sprintf("【用户即时诉求】：%s", strings.TrimSpace(craving)))
	return strings.Join(parts, "\n")
}

func (e *Engine) Decide(ctx context.Context, in Input) (Output, error) {
	exclSet := make(map[string]struct{}, len(in.Exclusions))
	for _, ex := range in.Exclusions {
		exclSet[ex] = struct{}{}
	}
	pool := make([]string, 0, len(in.Candidates))
	for _, c := range in.Candidates {
		if _, excluded := exclSet[c]; !excluded {
			pool = append(pool, c)
		}
	}

	activeModel := config.ResolveModelName(e.cfg.PublicPoolModel, e.cfg)
	if in.HasBYOK {
		activeModel = config.ResolveModelName(in.Model, e.cfg)
	}
	isGemini := config.IsGeminiDecisionModel(activeModel)
	isD1 := config.IsD1Model(activeModel)

	// Shortcut 1: Empty effective pool
	if len(pool) == 0 {
		return Output{
			Verdict:       VerdictImpasse,
			Alternatives:  []string{},
			Message:       "没有可用的候选就餐选项（所有候选均已被排除或候选池为空）。",
			Probabilities: map[string]float64{},
			IsAchievable:  0,
			IsIndifferent: 0,
			AutoLogged:    false,
			Model:         activeModel,
			UsedModelCall: false,
		}, nil
	}

	// Shortcut 2: Single candidate left
	if len(pool) == 1 {
		lone := pool[0]
		entry := newHistoryEntry(lone, string(VerdictDecisivePick), in.Craving)
		return Output{
			Verdict:        VerdictDecisivePick,
			Primary:        strPtr(lone),
			Alternatives:   []string{},
			Message:        fmt.Sprintf("候选池中仅剩唯一选择，不用纠结了，今天就是【%s】！", lone),
			Probabilities:  map[string]float64{lone: 1.0},
			Confidence:     1.0,
			IsAchievable:   1.0,
			IsIndifferent:  0.0,
			AutoLogged:     true,
			HistoryEntryID: strPtr(entry.ID),
			HistoryEntry:   &entry,
			Model:          activeModel,
			UsedModelCall:  false,
		}, nil
	}

	// Shortcut 3: Spontaneous random dining mode
	norm := strings.TrimSpace(in.Craving)
	lower := strings.ToLower(norm)
	isZhRandom := norm == "随便来个，吃啥都行无所谓" ||
		strings.Contains(norm, "随便都行") ||
		strings.Contains(norm, "随便来个")
	isEnRandom := lower == "anything is fine, surprise me" ||
		strings.Contains(lower, "anything is fine") ||
		strings.Contains(lower, "anything goes") ||
		strings.Contains(lower, "surprise me")
	if isZhRandom || isEnRandom {
		chosen := pool[rand.IntN(len(pool))]
		entry := newHistoryEntry(chosen, string(VerdictDecisivePick), in.Craving)
		msg := fmt.Sprintf("随性就餐模式触发！直接为你随机锁定：【%s】。尽情享用吧！", chosen)
		if !isZhRandom {
			msg = fmt.Sprintf("Spontaneous dining mode triggered! Randomly locked in: [%s]. Enjoy!", chosen)
		}
		return Output{
			Verdict:        VerdictDecisivePick,
			Primary:        strPtr(chosen),
			Alternatives:   []string{},
			Message:        msg,
			Probabilities:  map[string]float64{chosen: 1.0},
			Confidence:     1.0,
			IsAchievable:   1.0,
			IsIndifferent:  1.0,
			AutoLogged:     true,
			HistoryEntryID: strPtr(entry.ID),
			HistoryEntry:   &entry,
			Model:          activeModel,
			UsedModelCall:  false,
		}, nil
	}

	state := BuildStateContext(time.Now(), in.Craving, in.RecentHistory, in.Exclusions)

	// Explicit MOCK_MODE only (never silent production fallback).
	if e.cfg.MockMode {
		out := e.mockDecide(in.Craving, pool, activeModel)
		out.UsedModelCall = true
		return out, nil
	}

	// Resolve API key strictly without falling back to server keys on BYOK.
	var activeKey string
	if in.HasBYOK {
		activeKey = strings.TrimSpace(in.APIKey)
	} else if isGemini {
		activeKey = e.cfg.GeminiAPIKey
	} else if isD1 {
		activeKey = firstNonEmpty(e.cfg.LiquidAPIKey, e.cfg.TypeSafeAPIKey)
	} else {
		activeKey = firstNonEmpty(e.cfg.TypeSafeAPIKey, e.cfg.LiquidAPIKey)
	}
	if activeKey == "" {
		return Output{}, &UpstreamError{
			Status:  http.StatusServiceUnavailable,
			Message: "服务端尚未配置公共决策模型密钥，请在设置中填入个人 API Key 后重试。",
		}
	}

	// Resolve and validate upstream base URL.
	rawBase := ""
	if in.HasBYOK {
		rawBase = strings.TrimSpace(in.BaseURL)
		if u, err := url.Parse(rawBase); err == nil {
			h := strings.TrimRight(strings.ToLower(u.Hostname()), ".")
			if (u.Scheme == "https" || u.Scheme == "http") && h == "eat.march7th.codes" && u.User == nil && (u.Port() == "" || u.Port() == "443") {
				rawBase = ""
			}
		}
		if rawBase != "" {
			if _, err := netguard.ValidateUpstreamURL(rawBase); err != nil {
				return Output{}, &UpstreamError{
					Status:  http.StatusBadRequest,
					Message: "自定义网关地址不合法：仅支持公网 HTTPS 地址，禁止内网、回环及保留地址。",
					Err:     err,
				}
			}
		}
	}

	var out Output
	var err error
	if isGemini {
		endpoint := e.cfg.GeminiBaseURL
		if rawBase != "" {
			endpoint = config.NormalizeGeminiBaseURL(rawBase)
		}
		out, err = e.callGemini(ctx, endpoint, activeKey, activeModel, state, in.Craving, pool)
	} else {
		base := ""
		switch {
		case rawBase != "":
			base = config.NormalizeTypeSafeBaseURL(rawBase, isD1 || strings.Contains(strings.ToLower(rawBase), "liquid.ai"))
		case isD1 || (!in.HasBYOK && !config.HasVercelKeyPrefix(activeKey) && e.cfg.TypeSafeAPIKey == "" && e.cfg.LiquidAPIKey != ""):
			base = e.cfg.LiquidBaseURL
		case config.HasVercelKeyPrefix(activeKey):
			base = config.DefaultVercelBaseURL
		default:
			base = e.cfg.TypeSafeBaseURL
		}
		endpoint := strings.TrimRight(base, "/") + "/v1/systemone"
		out, err = e.callTypeSafe(ctx, endpoint, activeKey, activeModel, state, in.Craving, pool)
	}
	if err != nil {
		return Output{}, err
	}
	out.UsedModelCall = true
	return out, nil
}

func (e *Engine) callGemini(
	ctx context.Context,
	endpoint, apiKey, model, state, craving string,
	pool []string,
) (Output, error) {
	if _, err := netguard.ValidateUpstreamURL(endpoint); err != nil {
		return Output{}, &UpstreamError{
			Status:  http.StatusBadRequest,
			Message: "上游网关地址不合法或被安全策略拦截。",
			Err:     err,
		}
	}
	criteria := make(map[string]string, len(pool))
	for _, c := range pool {
		criteria[c] = c
	}
	payload := map[string]any{
		"model": model,
		"input": state,
		"questions": map[string]any{
			"is_achievable": map[string]any{
				"type":         "noul",
				"instructions": "用户的就餐诉求在现实中是否合理可行且不存在自相矛盾的冲突（例如既要极度油炸又要严格0热量0脂肪，或严格无辣但要求极辣等自相矛盾）",
			},
			"is_indifferent": map[string]any{
				"type":         "noul",
				"instructions": "用户是否表达了完全无所谓、吃啥都行、没有偏好倾向、极其随意的态度",
			},
			"candidate_choice": map[string]any{
				"type":         "choice",
				"instructions": "根据用户的诉求和上下文状态，从候选列表中选择最契合的就餐选项",
				"criteria":     criteria,
			},
		},
	}

	body, err := e.doJSONPost(ctx, endpoint, map[string]string{
		"x-goog-api-key": apiKey,
		"Content-Type":   "application/json",
		"Accept":         "application/json",
	}, payload)
	if err != nil {
		return Output{}, err
	}
	return e.parseAnswers(body, craving, pool, model)
}

func (e *Engine) callTypeSafe(
	ctx context.Context,
	endpoint, apiKey, model, state, craving string,
	pool []string,
) (Output, error) {
	if _, err := netguard.ValidateUpstreamURL(endpoint); err != nil {
		return Output{}, &UpstreamError{
			Status:  http.StatusBadRequest,
			Message: "上游网关地址不合法或被安全策略拦截。",
			Err:     err,
		}
	}
	criteria := make(map[string]any, len(pool))
	for _, c := range pool {
		criteria[c] = nil
	}
	payload := map[string]any{
		"state": state,
		"model": model,
		"questions": map[string]any{
			"is_achievable": map[string]any{
				"type":         "noul",
				"instructions": "用户的就餐诉求在现实中是否合理可行且不存在自相矛盾的冲突（例如既要极度油炸又要严格0热量0脂肪，或严格无辣但要求极辣等自相矛盾）",
			},
			"is_indifferent": map[string]any{
				"type":         "noul",
				"instructions": "用户是否表达了完全无所谓、吃啥都行、没有偏好倾向、极其随意的态度",
			},
			"candidate_choice": map[string]any{
				"type":         "choice",
				"instructions": "根据用户的诉求和上下文状态，从候选列表中选择最契合的就餐选项",
				"criteria":     criteria,
			},
		},
	}

	body, err := e.doJSONPost(ctx, endpoint, map[string]string{
		"Authorization": "Bearer " + apiKey,
		"Content-Type":  "application/json",
		"Accept":        "application/json",
	}, payload)
	if err != nil {
		return Output{}, err
	}
	return e.parseAnswers(body, craving, pool, model)
}

func (e *Engine) doJSONPost(ctx context.Context, endpoint string, headers map[string]string, payload any) ([]byte, error) {
	rawReq, err := json.Marshal(payload)
	if err != nil {
		return nil, &UpstreamError{Status: http.StatusInternalServerError, Message: "序列化模型请求失败。", Err: err}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(rawReq))
	if err != nil {
		return nil, &UpstreamError{Status: http.StatusBadRequest, Message: "构造上游请求失败。", Err: err}
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := e.httpClient.Do(req)
	if err != nil {
		if errors.Is(err, netguard.ErrUnsafeURL) {
			return nil, &UpstreamError{
				Status:  http.StatusBadRequest,
				Message: "自定义网关地址被安全策略拦截（禁止内网、回环及元数据地址）。",
				Err:     err,
			}
		}
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, &UpstreamError{
				Status:  http.StatusGatewayTimeout,
				Message: "上游决策模型响应超时，请稍后重试。",
				Err:     err,
			}
		}
		return nil, &UpstreamError{
			Status:  http.StatusBadGateway,
			Message: "无法连接上游决策模型网关，请检查网络或网关地址。",
			Err:     err,
		}
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, &UpstreamError{Status: http.StatusBadGateway, Message: "读取上游响应失败。", Err: err}
	}
	if resp.StatusCode >= 300 {
		switch resp.StatusCode {
		case http.StatusUnauthorized:
			return nil, &UpstreamError{Status: http.StatusUnauthorized, Message: "API Key 鉴权失败（401），请检查密钥是否正确。"}
		case http.StatusForbidden:
			return nil, &UpstreamError{Status: http.StatusForbidden, Message: "API Key 权限不足或被拒绝（403）。"}
		case http.StatusTooManyRequests:
			return nil, &UpstreamError{Status: http.StatusTooManyRequests, Message: "上游模型服务触发限流（429），请稍后重试。"}
		default:
			return nil, &UpstreamError{
				Status:  http.StatusBadGateway,
				Message: fmt.Sprintf("上游决策模型返回异常状态码（HTTP %d）。", resp.StatusCode),
			}
		}
	}
	return respBody, nil
}

type upstreamResponse struct {
	Answers struct {
		IsAchievable *struct {
			Noul *float64 `json:"noul"`
		} `json:"is_achievable"`
		IsIndifferent *struct {
			Noul *float64 `json:"noul"`
		} `json:"is_indifferent"`
		CandidateChoice *struct {
			Confidence    *float64           `json:"confidence"`
			Probabilities map[string]float64 `json:"probabilities"`
		} `json:"candidate_choice"`
	} `json:"answers"`
}

func (e *Engine) parseAnswers(body []byte, craving string, pool []string, model string) (Output, error) {
	var parsed upstreamResponse
	if err := json.Unmarshal(body, &parsed); err != nil {
		return Output{}, &UpstreamError{
			Status:  http.StatusBadGateway,
			Message: "上游决策模型返回了无法解析的响应格式。",
			Err:     err,
		}
	}
	if parsed.Answers.CandidateChoice == nil {
		return Output{}, &UpstreamError{
			Status:  http.StatusBadGateway,
			Message: "上游决策模型响应缺少候选概率分布。",
		}
	}

	isAchievable := 1.0
	if parsed.Answers.IsAchievable != nil && parsed.Answers.IsAchievable.Noul != nil {
		isAchievable = *parsed.Answers.IsAchievable.Noul
	}
	isIndifferent := 0.0
	if parsed.Answers.IsIndifferent != nil && parsed.Answers.IsIndifferent.Noul != nil {
		isIndifferent = *parsed.Answers.IsIndifferent.Noul
	}

	probs := make(map[string]float64, len(pool))
	maxProb := 0.0
	for _, c := range pool {
		p := parsed.Answers.CandidateChoice.Probabilities[c]
		if math.IsNaN(p) || math.IsInf(p, 0) || p < 0 {
			p = 0
		}
		probs[c] = p
		if p > maxProb {
			maxProb = p
		}
	}
	confidence := maxProb
	if parsed.Answers.CandidateChoice.Confidence != nil {
		confidence = *parsed.Answers.CandidateChoice.Confidence
	}
	return e.routeVerdict(craving, pool, isAchievable, isIndifferent, confidence, probs, model), nil
}

func (e *Engine) routeVerdict(
	craving string,
	pool []string,
	isAchievable, isIndifferent, confidence float64,
	probs map[string]float64,
	model string,
) Output {
	if isAchievable < 0.20 {
		return Output{
			Verdict:       VerdictImpasse,
			Alternatives:  []string{},
			Message:       "你的要求神仙也做不到，自相矛盾了，先喝杯热水冷静一下吧。",
			Probabilities: probs,
			Confidence:    confidence,
			IsAchievable:  isAchievable,
			IsIndifferent: isIndifferent,
			AutoLogged:    false,
			Model:         model,
		}
	}
	if isIndifferent > 0.80 {
		return Output{
			Verdict:       VerdictIndifference,
			Alternatives:  []string{},
			Message:       "检测到你今天完全不挑、毫无偏好，建议直接使用「开盲盒」功能碰碰运气！",
			Probabilities: probs,
			Confidence:    confidence,
			IsAchievable:  isAchievable,
			IsIndifferent: isIndifferent,
			AutoLogged:    false,
			Model:         model,
		}
	}

	type kv struct {
		name string
		prob float64
	}
	items := make([]kv, 0, len(probs))
	for name, prob := range probs {
		items = append(items, kv{name: name, prob: prob})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].prob == items[j].prob {
			return items[i].name < items[j].name
		}
		return items[i].prob > items[j].prob
	})
	top1 := items[0]
	var top2 kv
	if len(items) > 1 {
		top2 = items[1]
	}

	margin := top1.prob - top2.prob
	uniform := 1.0 / float64(len(pool))

	if confidence >= 0.70 && margin >= 0.20 {
		entry := newHistoryEntry(top1.name, string(VerdictDecisivePick), craving)
		return Output{
			Verdict:        VerdictDecisivePick,
			Primary:        strPtr(top1.name),
			Alternatives:   []string{},
			Message:        fmt.Sprintf("不用纠结了，今天就是【%s】！", top1.name),
			Probabilities:  probs,
			Confidence:     confidence,
			IsAchievable:   isAchievable,
			IsIndifferent:  isIndifferent,
			AutoLogged:     true,
			HistoryEntryID: strPtr(entry.ID),
			HistoryEntry:   &entry,
			Model:          model,
		}
	}

	if top2.name != "" && margin < 0.12 && (top1.prob+top2.prob) > (1.2*2*uniform) {
		contenders := []string{top1.name, top2.name}
		winner := contenders[rand.IntN(len(contenders))]
		entry := newHistoryEntry(winner, string(VerdictDilemmaDuel), craving)
		return Output{
			Verdict:        VerdictDilemmaDuel,
			Primary:        strPtr(winner),
			Alternatives:   contenders,
			Message:        fmt.Sprintf("势均力敌！在【%s vs %s】中决出胜者：【%s】！", top1.name, top2.name, winner),
			Probabilities:  probs,
			Confidence:     confidence,
			IsAchievable:   isAchievable,
			IsIndifferent:  isIndifferent,
			AutoLogged:     true,
			HistoryEntryID: strPtr(entry.ID),
			HistoryEntry:   &entry,
			Model:          model,
		}
	}

	alts := []string{}
	if top2.name != "" {
		alts = []string{top2.name}
	}
	entry := newHistoryEntry(top1.name, string(VerdictSoftPick), craving)
	return Output{
		Verdict:        VerdictSoftPick,
		Primary:        strPtr(top1.name),
		Alternatives:   alts,
		Message:        fmt.Sprintf("为你推荐【%s】，如果今天不顺路也可以选【%s】。", top1.name, top2.name),
		Probabilities:  probs,
		Confidence:     confidence,
		IsAchievable:   isAchievable,
		IsIndifferent:  isIndifferent,
		AutoLogged:     true,
		HistoryEntryID: strPtr(entry.ID),
		HistoryEntry:   &entry,
		Model:          model,
	}
}

func (e *Engine) mockDecide(craving string, pool []string, model string) Output {
	for _, kw := range []string{"0卡0油", "0热量", "神仙也做不到", "既要油炸又要减脂"} {
		if strings.Contains(craving, kw) {
			probs := make(map[string]float64, len(pool))
			for _, c := range pool {
				probs[c] = 1.0 / float64(len(pool))
			}
			return e.routeVerdict(craving, pool, 0.05, 0.10, 0.10, probs, model)
		}
	}
	for _, kw := range []string{"随便", "都行", "不挑", "无所谓"} {
		if strings.Contains(craving, kw) {
			probs := make(map[string]float64, len(pool))
			for _, c := range pool {
				probs[c] = 1.0 / float64(len(pool))
			}
			return e.routeVerdict(craving, pool, 0.95, 0.92, 0.10, probs, model)
		}
	}

	scores := make(map[string]float64, len(pool))
	total := 0.0
	for _, c := range pool {
		s := 0.05
		if (strings.Contains(craving, "面") || strings.Contains(craving, "热汤")) && (strings.Contains(c, "面") || strings.Contains(c, "烫")) {
			s += 0.40
		}
		if (strings.Contains(craving, "快餐") || strings.Contains(craving, "汉堡") || strings.Contains(craving, "炸鸡")) && strings.Contains(c, "麦当劳") {
			s += 0.60
		}
		if (strings.Contains(craving, "米饭") || strings.Contains(craving, "饱腹")) && (strings.Contains(c, "饭") || strings.Contains(c, "黄焖鸡")) {
			s += 0.45
		}
		if (strings.Contains(craving, "清淡") || strings.Contains(craving, "减脂")) && (strings.Contains(c, "沙拉") || strings.Contains(c, "关东煮")) {
			s += 0.50
		}
		if (strings.Contains(craving, "纠结") || strings.Contains(craving, "对决")) && (strings.Contains(c, "麻辣烫") || strings.Contains(c, "重庆小面")) {
			s += 0.35
		}
		scores[c] = s
		total += s
	}

	probs := make(map[string]float64, len(pool))
	vals := make([]float64, 0, len(pool))
	for _, c := range pool {
		p := math.Round((scores[c]/total)*10000) / 10000
		probs[c] = p
		vals = append(vals, p)
	}
	sort.Slice(vals, func(i, j int) bool { return vals[i] > vals[j] })
	margin := 1.0
	if len(vals) > 1 {
		margin = vals[0] - vals[1]
	}
	conf := 0.55
	if margin > 0.25 {
		conf = 0.85
	}
	return e.routeVerdict(craving, pool, 0.95, 0.05, conf, probs, model)
}

func newHistoryEntry(candidate, verdictType, craving string) HistoryEntry {
	return HistoryEntry{
		ID:          uuid.NewString(),
		Timestamp:   time.Now().UTC().Format(time.RFC3339),
		Candidate:   strings.TrimSpace(candidate),
		VerdictType: verdictType,
		Craving:     strings.TrimSpace(craving),
	}
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if trimmed := strings.TrimSpace(v); trimmed != "" {
			return trimmed
		}
	}
	return ""
}
