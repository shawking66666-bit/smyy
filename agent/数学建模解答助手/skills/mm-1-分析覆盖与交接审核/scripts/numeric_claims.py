"""Recompute sourced numeric assertions using explicit SI factors."""

import math
import re
from collections import Counter


def dimensions(unit):
    result = Counter()
    if unit == "1":
        return result
    if not unit.strip():
        raise ValueError("缺少单位，无量纲请写 1")
    for token in unit.split():
        match = re.fullmatch(r"(kg|m|s|K)(?:\^(-?\d+))?", token)
        if not match:
            raise ValueError(f"使用 SI 基本单位 kg/m/s/K 的幂表示单位，收到 {unit!r}")
        result[match[1]] += int(match[2] or 1)
    return result


def finite(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("需要有限数值")
    return value


def product(factors):
    value = 1.0
    units = Counter()
    for factor in factors:
        if not factor["source"].strip():
            raise ValueError("公式因子缺少来源")
        power = factor.get("power", 1)
        if type(power) is not int:
            raise ValueError("公式因子的幂须为整数")
        value *= finite(factor["value"]) ** power
        for name, degree in dimensions(factor["unit"]).items():
            units[name] += degree * power
    return finite(value), {name: degree for name, degree in units.items() if degree}


def check_claims(contract, review, question_ids):
    active = set(question_ids)
    entries = [((task["question_id"], claim["id"]), claim) for task in contract["tasks"]
               if task["question_id"] in active for claim in task.get("numeric_claims", [])]
    claims = dict(entries)
    if len(claims) != len(entries):
        raise ValueError("重复数值断言 ID")
    checked = set()
    results = []
    for rule in review.get("numeric_checks", []):
        key = (rule["question_id"], rule["id"])
        if key[0] not in active:
            continue
        result = {"question_id": key[0], "id": key[1], "source": rule.get("source"), "status": "FAIL"}
        results.append(result)
        try:
            if key in checked or not rule["source"].strip():
                raise ValueError("重复检查或公式缺少来源")
            checked.add(key)
            claim = claims[key]
            actual, units = product(rule["factors"])
            for exponent in rule.get("exponents", []):
                argument, exp_units = product(exponent)
                if exp_units:
                    raise ValueError(f"指数必须无量纲，实际 {exp_units}")
                actual *= math.exp(argument)
            expected = finite(claim["value"])
            tolerance = finite(rule["abs_tol"])
            result.update(actual=finite(actual), expected=expected, unit=claim["unit"], abs_tol=tolerance)
            wanted_units = {name: degree for name, degree in dimensions(claim["unit"]).items() if degree}
            if units != wanted_units:
                raise ValueError(f"公式量纲 {units} 与断言量纲 {wanted_units} 不同")
            if tolerance < 0 or abs(actual - expected) > tolerance:
                raise ValueError(f"计算值 {actual:g} 与断言 {expected:g} 超出允许差 {tolerance:g}")
            result["status"] = "PASS"
        except (ValueError, TypeError, KeyError, AttributeError, ArithmeticError) as error:
            result["detail"] = str(error)
    for qid, claim_id in sorted(claims.keys() - checked):
        results.append({"question_id": qid, "id": claim_id, "status": "NOT_TESTED", "detail": "缺独立复算"})
    return results
