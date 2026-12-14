import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env file from project root
load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = BASE_DIR / "data"

CANDIDATES_FILE = DATA_DIR / "candidates.json"
HISTORY_FILE = DATA_DIR / "history.json"

TYPESAFE_API_KEY = (
    os.getenv("TYPESAFE_API_KEY") or
    os.getenv("AI_GATEWAY_API_KEY") or
    os.getenv("VERCEL_API_KEY") or
    ""
)
JEV_MODEL = os.getenv("JEV_MODEL", "jev-latest")

def normalize_base_url(url: str, is_liquid: bool = False) -> str:
    cleaned = (url or "").strip().rstrip("/")
    if not cleaned:
        return ""
    for suffix in ["/v1/systemone", "/systemone", "/v1"]:
        if cleaned.endswith(suffix):
            cleaned = cleaned[:-len(suffix)].rstrip("/")
            break
    if (is_liquid or "liquid.ai" in cleaned) and cleaned == "https://api.liquid.ai":
        cleaned = "https://api.liquid.ai/decisions"
    return cleaned

# Base URL for TypeSafe / Vercel AI Gateway (safely stripped of endpoint suffixes)
TYPESAFE_BASE_URL = normalize_base_url(os.getenv("TYPESAFE_BASE_URL", ""))
if not TYPESAFE_BASE_URL:
    if any(TYPESAFE_API_KEY.startswith(prefix) for prefix in ["vck_", "vcl_", "vercel_"]):
        TYPESAFE_BASE_URL = "https://ai-gateway.vercel.sh/typesafe"
    else:
        TYPESAFE_BASE_URL = "https://api.typesafe.ai"

# Liquid AI & D1 model configuration
LIQUID_API_KEY = os.getenv("LIQUID_API_KEY", "").strip()
D1_MODEL = os.getenv("D1_MODEL", "d1:free").strip()

LIQUID_BASE_URL = normalize_base_url(os.getenv("LIQUID_BASE_URL", ""), is_liquid=True)
if not LIQUID_BASE_URL:
    LIQUID_BASE_URL = "https://api.liquid.ai/decisions"

# Google Gemini Decision 1 configuration (default public quota pool model)
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_DECISION_MODEL = os.getenv("GEMINI_DECISION_MODEL", "gemini-decision-1").strip()


def normalize_gemini_base_url(url: str) -> str:
    cleaned = (url or "").strip().rstrip("/")
    if not cleaned:
        return "https://generativelanguage.googleapis.com/v1beta/decisions"
    if cleaned.endswith("/v1beta/decisions"):
        return cleaned
    if cleaned.endswith("/v1beta"):
        return f"{cleaned}/decisions"
    return f"{cleaned}/v1beta/decisions"


GEMINI_BASE_URL = normalize_gemini_base_url(os.getenv("GEMINI_BASE_URL", ""))
PUBLIC_POOL_MODEL = os.getenv("PUBLIC_POOL_MODEL", GEMINI_DECISION_MODEL).strip() or GEMINI_DECISION_MODEL

# Default model: defaults to Gemini Decision 1 for the public quota pool unless overridden
DEFAULT_MODEL = (
    os.getenv("DEFAULT_MODEL")
    or os.getenv("DECISION_MODEL")
    or PUBLIC_POOL_MODEL
)

def is_d1_model(model: str | None) -> bool:
    if not model:
        return False
    m = model.strip().lower()
    return m == "d1" or m.startswith("d1:") or "d1" in m


def is_gemini_decision_model(model: str | None) -> bool:
    if not model:
        return False
    m = model.strip().lower()
    return m in {"gemini", "gemini-decision", "gemini-decision-1"} or "gemini-decision" in m


def resolve_model_name(model: str | None) -> str:
    if not model or not model.strip():
        return DEFAULT_MODEL
    m = model.strip()
    if m.lower() in {"gemini", "gemini-decision", "gemini-decision-1"}:
        return GEMINI_DECISION_MODEL
    if m.lower() == "d1":
        return D1_MODEL
    if m.lower() == "jev":
        return JEV_MODEL
    return m
# History lookback window in hours for state context suppression
HISTORY_WINDOW_HOURS = int(os.getenv("HISTORY_WINDOW_HOURS", "48"))

# Hard capacity cap for candidate pool
CANDIDATE_POOL_CAP = int(os.getenv("CANDIDATE_POOL_CAP", "36"))
