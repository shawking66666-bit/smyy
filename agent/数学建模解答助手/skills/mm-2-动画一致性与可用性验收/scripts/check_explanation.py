"""Run independent explanation-v1 static QA through the existing wrapper."""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mm-2-Web动画实现规范/scripts"))
from modules.explanation_qa import check_explanation


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--animation", required=True)
    parser.add_argument("--out")
    args = parser.parse_args()
    items = check_explanation(args.animation)
    summary = {key: sum(item["status"] == value for item in items) for key, value in (("pass", "PASS"), ("fail", "FAIL"), ("not_tested", "NOT_TESTED"))}
    payload = {"protocol": "explanation-v1", "items": items, "summary": summary}
    out = Path(args.out) if args.out else Path(args.animation).parent / "qa/qa_animation.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload, ensure_ascii=False))
    return 1 if summary["fail"] else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
