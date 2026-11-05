"""Read-only catalog and contract preflight. Invoke with the existing <RUN> wrapper."""
from __future__ import annotations

import argparse
import json
import sys

from modules.explanation_contract import (
    ContractError, list_templates, load_json, template_detail, validate_spec,
)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    operations = parser.add_subparsers(dest="operation", required=True)
    listing = operations.add_parser("list_templates")
    listing.add_argument("--scope", choices=("global", "question"))
    listing.add_argument("--purpose")
    listing.add_argument("--data-shape")
    listing.add_argument("--mode", choices=("explain", "replay", "compute"))
    detail = operations.add_parser("get_template")
    detail.add_argument("--template-id", required=True)
    detail.add_argument("--version", required=True)
    validation = operations.add_parser("validate_spec")
    validation.add_argument("--spec", required=True)
    args = parser.parse_args(argv)
    try:
        if args.operation == "list_templates":
            payload = list_templates(args.scope, args.purpose, args.data_shape, args.mode)
        elif args.operation == "get_template":
            payload = template_detail(args.template_id, args.version)
        else:
            payload = validate_spec(load_json(args.spec))
    except ContractError as exc:
        payload = {"status": "error", "errors": [exc.error]}
    except (OSError, json.JSONDecodeError) as exc:
        payload = {"status": "error", "errors": [{"code": "INPUT_ACCESS_ERROR" if isinstance(exc, OSError) else "INVALID_SPEC",
                   "field_path": "$.spec", "message": str(exc)}]}
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 1 if payload["status"] == "error" else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
