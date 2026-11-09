"""Read-only catalog and contract preflight. Invoke with the existing <RUN> wrapper."""
from __future__ import annotations

import argparse
import json
import sys

from modules.explanation_contract import (
    ContractError, list_templates, load_json, template_detail, validate_spec,
)
from modules.explanation_inputs import check_sources, resolve_inputs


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
    validation.add_argument("--inputs", help="Injected input manifest; reads and verifies the referenced files")
    sources = operations.add_parser("check_sources")
    sources.add_argument("--animation", required=True)
    sources.add_argument("--inputs", required=True, help="Current authoritative input manifest")
    args = parser.parse_args(argv)
    try:
        if args.operation == "list_templates":
            payload = list_templates(args.scope, args.purpose, args.data_shape, args.mode)
        elif args.operation == "get_template":
            payload = template_detail(args.template_id, args.version)
        elif args.operation == "check_sources":
            payload = check_sources(args.animation, args.inputs)
        else:
            spec = load_json(args.spec)
            payload = validate_spec(spec)
            if args.inputs:
                resolved = resolve_inputs(spec, args.inputs)
                payload.update(inputs_verified=True, documents=resolved["documents"], data_summary=resolved["data_summary"], notice="Structure, references and actual input bytes verified; analysis semantics and rendered delivery are not verified")
    except ContractError as exc:
        payload = {"status": "error", "errors": [exc.error]}
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        payload = {"status": "error", "errors": [{"code": "INVALID_SPEC" if isinstance(exc, json.JSONDecodeError) else "INPUT_ACCESS_ERROR",
                   "field_path": "$.spec", "message": str(exc)}]}
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 1 if payload["status"] == "error" else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
