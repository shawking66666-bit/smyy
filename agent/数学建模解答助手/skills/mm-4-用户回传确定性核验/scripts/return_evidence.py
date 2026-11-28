"""Read the S4 evidence frozen for downstream use."""

import hashlib
import json
from decimal import Decimal


def load_verified_return(problem_contract, return_check, return_qa, claims_path):
    paths = {
        "problem_contract": problem_contract,
        "return_check": return_check,
        "return_qa": return_qa,
        "claims": claims_path,
    }
    contents = {name: path.read_bytes() for name, path in paths.items()}
    hashes = {name: hashlib.sha256(data).hexdigest() for name, data in contents.items()}
    problem, returned, qa, claims = (
        json.loads(data.decode("utf-8-sig"), parse_float=Decimal) for data in contents.values()
    )
    case = problem["case_id"]
    if not case or any(doc["case_id"] != case for doc in (returned, qa, claims)):
        raise ValueError("case_id mismatch")
    if (returned["status"] != "PASS" or qa["status"] != "PASS" or qa.get("blocking")
            or returned["p0"]["status"] not in ("PASS", "NEEDS_REVIEW")):
        raise ValueError("S4 machine and independent checks must clear the return")
    if (returned["problem_contract_sha256"] != hashes["problem_contract"]
            or claims["code_revision"] != returned["code_revision"]
            or claims["return_check_sha256"] != hashes["return_check"]
            or qa["return_check_sha256"] != hashes["return_check"]
            or qa["claims_sha256"] != hashes["claims"]):
        raise ValueError("S4 evidence is stale or belongs to a different revision")
    return problem, returned, qa, claims, hashes


def resolved_s4_review(review, *, required=True):
    status = review.get("status")
    allowed = {"PASS", "NOT_APPLICABLE"}
    if not required:
        allowed.add("NOT_TESTED")
    if status in allowed and str(review.get("evidence") or "").strip():
        return status
    return None
