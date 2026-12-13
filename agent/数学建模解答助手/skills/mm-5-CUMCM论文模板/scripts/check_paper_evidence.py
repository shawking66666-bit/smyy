#!/usr/bin/env python3
"""Check registered paper statements and deliverables against current S4 evidence."""
import argparse
import hashlib
import json
import re
import sys
from decimal import Decimal, DecimalException, ROUND_HALF_UP
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from search_refs import reference_exclusion_reason
sys.path.pop(0)

_RETURN_SCRIPTS = Path(__file__).resolve().parents[2] / "mm-4-用户回传确定性核验" / "scripts"
sys.path.insert(0, str(_RETURN_SCRIPTS))
from return_evidence import load_verified_return, resolved_s4_review
sys.path.pop(0)


NUMBER = re.compile(r"[+\-−]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?%?")
STATUS = {"未通过": "FAIL", "未能通过": "FAIL", "未全部通过": "FAIL", "不通过": "FAIL",
          "未执行": "NOT_TESTED", "未检验": "NOT_TESTED",
          "不适用": "NOT_APPLICABLE", "待复核": "NEEDS_REVIEW", "通过": "PASS", "失败": "FAIL"}
STATUS_RE = re.compile("|".join(STATUS))
REF = re.compile(r"^\[([1-9][0-9]*)\]\s*(.+)$")
CITE = re.compile(r"(?<!!)\[([1-9][0-9]*(?:\s*[,，、]\s*[1-9][0-9]*)*)\](?!\()")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"), parse_float=Decimal)


def indexed(rows, *keys):
    if not isinstance(rows, list):
        raise ValueError(f"expected list for {keys}")
    result = {}
    for row in rows:
        parts = tuple(row[key] for key in keys)
        if any(not isinstance(part, (str, int)) or not str(part).strip() for part in parts):
            raise ValueError(f"invalid id: {parts}")
        key = parts[0] if len(keys) == 1 else parts
        if key in result:
            raise ValueError(f"duplicate id: {key}")
        result[key] = row
    return result


def quote_at(lines, row):
    line, quote = row["line"], row["quote"]
    if (type(line) is not int or not 1 <= line <= len(lines) or not isinstance(quote, str)
            or not quote.strip() or quote not in lines[line - 1] or lines[line - 1].lstrip().startswith("#")
            or lines[line - 1].strip() == "【待用户补充附录】"):
        raise ValueError(f"line {line}: quote not found in paper body or table")
    return quote


def check_claim(lines, claim, ref):
    if claim["status"] != "PASS" or any(claim[key] != ref[key] for key in ("question_id", "unit", "time_basis")):
        raise ValueError("claim status, question, unit or time basis differs from S4")
    if not ref["occurrences"]:
        raise ValueError("no paper occurrences")
    value = Decimal(str(claim["value"]))
    if not value.is_finite():
        raise ValueError("non-finite claim value")
    for occurrence in ref["occurrences"]:
        quote = quote_at(lines, occurrence)
        literal = occurrence["literal"]
        if not NUMBER.fullmatch(literal) or literal not in NUMBER.findall(quote):
            raise ValueError(f"line {occurrence['line']}: number not found as a token")
        if literal.endswith("%") and ref["unit"] != "%":
            raise ValueError(f"line {occurrence['line']}: unexpected percent notation")
        unit_quote = quote_at(lines, occurrence["unit_anchor"]) if "unit_anchor" in occurrence else quote
        unit = re.escape(ref["unit"])
        if ref["unit"] != "1" and not re.search(r"(?<![A-Za-z\u3400-\u9fff/])" + unit + r"(?![A-Za-z/])", unit_quote):
            raise ValueError(f"line {occurrence['line']}: unit {ref['unit']} not present")
        rendered = Decimal(literal.rstrip("%").replace(",", "").replace("−", "-"))
        expected = value.quantize(Decimal(1).scaleb(rendered.as_tuple().exponent), rounding=ROUND_HALF_UP)
        if rendered != expected:
            raise ValueError(f"line {occurrence['line']}: paper={literal}; expected={expected} {ref['unit']}")


def check_material(base, files, row):
    name = row["artifact_path"]
    path = (base / name).resolve()
    if Path(name).is_absolute() or not path.is_relative_to(base.resolve()) or not path.is_file():
        raise ValueError(f"submission file missing or outside delivery directory: {name}")
    if not path.stat().st_size or digest(path) != files[name]["sha256"]:
        raise ValueError(f"empty submission file or SHA-256 mismatch: {name}")


def check_status(lines, occurrence, expected):
    actual = {STATUS[token] for token in STATUS_RE.findall(quote_at(lines, occurrence))}
    if actual != {expected}:
        raise ValueError(f"line {occurrence['line']}: paper={sorted(actual)}; evidence={expected}")


def check_references(lines, supporting):
    bibliography = {}
    cited = set()
    in_refs = False
    pending = False
    reference_text = []
    fenced = None
    for line in lines:
        fence = re.match(r"^\s*(`{3,}|~{3,})", line)
        if fence:
            if not fenced:
                fenced = fence[1]
            elif fence[1].startswith(fenced):
                fenced = None
            continue
        if fenced:
            continue
        if re.match(r"^#{1,6}\s+", line):
            in_refs = line.rstrip().endswith("参考文献")
            continue
        if in_refs and line.strip():
            reference_text.append(line)
        if in_refs and "【待用户补充参考文献】" in line:
            pending = True
        match = REF.match(line.strip())
        if in_refs and match:
            number = int(match[1])
            if number in bibliography:
                raise ValueError(f"duplicate reference [{number}]")
            bibliography[number] = match[2].strip()
        elif not in_refs:
            prose = re.sub(r"`[^`]+`", "", line)
            cited.update(int(n) for group in CITE.findall(prose) for n in re.findall(r"[0-9]+", group))
    records = indexed(supporting["references"], "citation_number")
    mode = supporting["references_mode"]
    if mode == 'empty':
        if reference_text or records or cited or supporting.get('reference_keywords') or any('[待引]' in line or re.search(r'\\(?:cite\w*|nocite|bibliography|printbibliography)\b', line) for line in lines):
            raise ValueError('empty references requires a blank section and no citations or placeholders')
        if not any(re.match(r'^#{1,6}\s+.*参考文献\s*$', line) for line in lines):
            raise ValueError('missing references heading')
        return '参考文献按用户要求留空，来源证据另存支撑台账'
    if mode == "user_fill":
        if bibliography or records or cited or not pending:
            raise ValueError("user_fill needs a placeholder and no numbered references")
        return "references pending user input"
    if mode not in ("verified_auto", "user_provided") or pending or not bibliography or cited != set(bibliography) or set(records) != cited:
        raise ValueError("numbered citations, bibliography and reference records differ")
    for number, entry in records.items():
        reason = reference_exclusion_reason({'citation': bibliography[number]})
        if reason:
            raise ValueError(f'reference [{number}]: {reason}')
        if (entry["bibliographic_text"].strip() != bibliography[number]
                or not entry["source_locator"].strip() or not entry["verification_basis"].strip()):
            raise ValueError(f"reference [{number}] lacks matching text or source evidence")
    return f"{len(records)} cited reference(s) matched to recorded sources"


def check(args):
    lines = args.markdown.read_text(encoding="utf-8-sig").splitlines()
    supporting = read_json(args.supporting)
    problem, returned, qa, claims, _ = load_verified_return(
        args.problem_contract, args.return_check, args.return_qa, args.claims)
    if supporting["case_id"] != problem["case_id"]:
        raise ValueError("case_id mismatch")

    results = []

    def verify(item, operation, *values):
        try:
            detail = operation(*values)
            results.append(dict(item=item, status="PASS", detail=detail or "matched"))
        except (ValueError, TypeError, KeyError, AttributeError, OSError, DecimalException) as error:
            results.append(dict(item=item, status="FAIL", detail=str(error)))

    cover = indexed(supporting["coverage"], "question_id", "deliverable_id")
    files = indexed(supporting.get("files", []), "path")
    for task in problem["tasks"]:
        for requirement in task["deliverables"]:
            key = (task["question_id"], requirement["deliverable_id"])
            item = "coverage:" + "/".join(key)
            row = cover.get(key)
            if not row or row.get("status") != "COVERED":
                results.append(dict(item=item, status="FAIL", detail="required deliverable not covered"))
            elif requirement.get("delivery_kind") == "file":
                verify(item, check_material, args.markdown.parent, files, row)
            else:
                verify(item, quote_at, lines, row)
    claim_index = indexed(claims["claims"], "claim_id")
    refs = indexed(supporting["claim_refs"], "claim_id")
    for cid, claim in claim_index.items():
        if claim.get("required_in_paper") is True and cid not in refs:
            results.append(dict(item="claim:" + cid, status="FAIL", detail="required claim has no paper occurrence"))
    for ref in refs.values():
        cid = ref["claim_id"]
        if cid not in claim_index:
            results.append(dict(item="claim:" + cid, status="FAIL", detail="claim not found in current S4 ledger"))
        else:
            verify("claim:" + cid, check_claim, lines, claim_index[cid], ref)
    checks = indexed(returned["p0"]["checks"], "item")
    reviews = indexed(qa.get("p0_reviews", []), "item")
    statuses = {item: entry["status"] for item, entry in checks.items()}
    for item, entry in checks.items():
        if entry["status"] != "NEEDS_REVIEW" or entry.get("phase") != "S4":
            continue
        if item not in reviews:
            results.append(dict(item="review:" + item, status="FAIL", detail="missing S4 review"))
            continue
        status = resolved_s4_review(reviews[item], required=entry.get("required") is not False)
        if status is None:
            results.append(dict(item="review:" + item, status="FAIL", detail="S4 review not cleared or missing evidence"))
        else:
            statuses[item] = status
    for occurrence in supporting["check_refs"]:
        item = occurrence["item"]
        if item in statuses:
            verify("check:" + item, check_status, lines, occurrence, statuses[item])
        else:
            results.append(dict(item="check:" + item, status="FAIL", detail="check not found in current S4 report"))
    verify("references", check_references, lines, supporting)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("markdown", "supporting", "problem-contract", "return-check", "return-qa", "claims", "out"):
        parser.add_argument("--" + arg, required=True, type=Path)
    args = parser.parse_args()
    try:
        results = check(args)
    except (ValueError, TypeError, KeyError, AttributeError, OSError, DecimalException) as error:
        results = [dict(item="input", status="FAIL", detail=str(error))]
    status = "PASS" if all(row["status"] == "PASS" for row in results) else "FAIL"
    args.out.parent.mkdir(parents=True, exist_ok=True)
    inputs = {name: digest(path) for name, path in vars(args).items() if name != "out" and path.is_file()}
    args.out.write_text(json.dumps({"status": status, "input_sha256": inputs, "checks": results},
                                   ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{status}: {args.out}")
    return 0 if status == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
