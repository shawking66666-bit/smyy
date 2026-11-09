"""Render a validated explanation spec with explicitly injected source documents."""
import argparse
import json
import sys

from modules.explanation_contract import ContractError
from modules.explanation_render import generate


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--spec", required=True)
    parser.add_argument("--inputs", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--previous", help="Previous delivery directory for a presentation-only revision")
    args = parser.parse_args(argv)
    try:
        payload = generate(args.spec, args.inputs, args.out_dir, args.previous)
    except ContractError as exc:
        payload = {"status": "error", "errors": [exc.error]}
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        payload = {"status": "error", "errors": [{"code": "INVALID_SPEC" if isinstance(exc, json.JSONDecodeError) else "INPUT_ACCESS_ERROR", "field_path": "$.inputs", "message": str(exc)}]}
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 1 if payload["status"] == "error" else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
