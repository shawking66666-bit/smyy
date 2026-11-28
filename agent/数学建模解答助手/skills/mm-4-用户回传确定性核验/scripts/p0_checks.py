"""Bounded declarative checks over verified return data; never execute submitted code."""
import csv
from decimal import Decimal, DecimalException, InvalidOperation
from simulation_checks import TYPES, check_simulation


def number(value):
    if isinstance(value, bool) or value is None:
        raise ValueError("expected finite number")
    try:
        result = Decimal(str(value))
    except InvalidOperation as error:
        raise ValueError("expected finite number") from error
    if not result.is_finite():
        raise ValueError("expected finite number")
    return result


def verify_p0(expected, problem, problem_sha256, root, read_json, safe_file, structural, load_xlsx):
    contract = expected.get("p0_contract")
    if "p0_contract" not in expected:
        return {"status": "NOT_TESTED", "checks": [], "detail": "legacy contract has no p0_contract"}
    if not structural:
        return {"status": "NOT_TESTED", "checks": [], "detail": "structural verification failed"}
    if not isinstance(problem, dict):
        return {"status": "NOT_TESTED", "checks": [], "detail": "problem contract not provided"}
    results = []
    def record(item, status, detail, **extra):
        results.append({"item": item, "status": status, "detail": detail, **extra})

    try:
        if not isinstance(contract, dict) or problem.get("case_id") != expected.get("case_id"):
            raise ValueError("invalid P0 contract or case_id mismatch")
        if contract.get("problem_contract_sha256") != problem_sha256:
            raise ValueError("problem contract sha256 mismatch; review current S1/S3 revisions")
        tasks = problem.get("tasks")
        mappings, rules = contract.get("requirements"), contract.get("checks")
        if not isinstance(tasks, list) or not tasks or not isinstance(mappings, list) or not isinstance(rules, list):
            raise ValueError("tasks, requirements and checks must be arrays")
        required = set()
        questions = set()
        for task in tasks:
            qid = task.get("question_id")
            deliverables = task.get("deliverables")
            if not isinstance(qid, str) or not qid or qid in questions or not isinstance(deliverables, list) or not deliverables:
                raise ValueError("each question needs a unique id and deliverables")
            questions.add(qid)
            for deliverable in deliverables:
                did = deliverable.get("deliverable_id")
                if not isinstance(did, str) or not did or (qid, did) in required:
                    raise ValueError("missing/duplicate deliverable id")
                required.add((qid, did))
        outputs = {item["path"]: item for item in expected["outputs"]}
        mapped = set()
        for mapping in mappings:
            key = (mapping.get("question_id"), mapping.get("deliverable_id"))
            paths = mapping.get("output_paths")
            if key not in required or key in mapped:
                raise ValueError(f"invalid or duplicate requirement mapping: {key}")
            mapped.add(key)
            metadata = {"question_id": key[0], "deliverable_id": key[1]}
            if mapping.get("phase") == "paper":
                if paths or not isinstance(mapping.get("review"), str) or not mapping["review"].strip():
                    raise ValueError(f"paper mapping needs review instructions and no output paths: {key}")
                record("coverage:" + "/".join(key), "NEEDS_REVIEW", mapping["review"], phase="S5", **metadata)
                continue
            if mapping.get("phase", "return") != "return" or not isinstance(paths, list) or not paths:
                raise ValueError(f"invalid return mapping: {key}")
            if any(path not in outputs or outputs[path].get("question_id") != key[0] for path in paths):
                raise ValueError(f"missing or cross-question output: {key}")
            record("coverage:" + "/".join(key), "PASS", "deliverable mapped to verified output", paths=paths, **metadata)
        for qid, did in sorted(required - mapped):
            record("coverage:" + qid + "/" + did, "FAIL", "deliverable not mapped", question_id=qid, deliverable_id=did)
        seen = set()
        checked_questions = set()
        required_checks = {(task["question_id"], item["id"]): item for task in tasks
                           for item in task.get("runtime_checks", [])}
        matched_checks = set()
        for rule in rules:
            rid = rule.get("id")
            if not isinstance(rid, str) or not rid or rid in seen:
                raise ValueError("missing/duplicate check id")
            seen.add(rid)
            qid = rule.get("question_id")
            if qid not in questions or not isinstance(rule.get("source"), str) or not rule["source"].strip():
                raise ValueError(f"invalid check question or missing source: {rid}")
            checked_questions.add(qid)
            key = (qid, rid)
            required_check = rule.get("required", True)
            if not isinstance(required_check, bool) or (not required_check and rule.get("type") != "review"):
                raise ValueError(f"only review checks may declare required=false: {rid}")
            if key in required_checks:
                frozen = required_checks[key]
                if (required_check != frozen.get("required", True)
                        or any(rule.get(field) != value for field, value in frozen.items() if field != "required")):
                    raise ValueError(f"runtime check differs from approved criteria for {qid}/{rid}")
                matched_checks.add(key)
            metadata = {"question_id": qid, "source": rule["source"]}
            if rule.get("type") == "review":
                if not isinstance(rule.get("review"), str) or not rule["review"].strip():
                    raise ValueError(f"review check needs an evidence requirement: {rid}")
                record("review:" + rid, "NEEDS_REVIEW", rule["review"], phase="S4",
                       required=required_check, **metadata)
                continue
            path = rule.get("path")
            item = outputs.get(path)
            if rule.get("type") in TYPES:
                def table(name, units, sheet=None, *, terminal=False):
                    output = outputs[name]
                    if output["question_id"] != qid:
                        end = output.get("end") or {}
                        if not terminal or not rule.get("event_ref") or end.get("event_ref") != rule["event_ref"]:
                            raise ValueError(f"cross-question evidence requires the same approved end event: {name}")
                    if output["kind"] not in ("csv", "json", "xlsx"):
                        raise ValueError(f"invalid evidence path {name}")
                    fields = {field["name"]: field["unit"] for field in output["fields"]}
                    if any(not unit or fields.get(col) != unit for col, unit in units.items()):
                        raise ValueError(f"evidence units or fields do not match {name}: {units}")
                    evidence.add(name)
                    file = safe_file(root, name, kind=output["kind"])
                    if output["kind"] == "xlsx":
                        data = load_xlsx(file, sheet or output.get("sheet"))
                        positions = [data.col_index(col) for col in units]
                        if any(i is None for i in positions):
                            raise ValueError(f"missing XLSX evidence columns {name}")
                        return ([row[i] for i in positions] for row in data.rows)
                    return ([row[col] for col in units] for row in read_rows(output, file, read_json))

                evidence = set()
                try:
                    status, detail = check_simulation(rule, table, number)
                except (ValueError, TypeError, KeyError, OSError, RuntimeError, DecimalException, csv.Error) as error:
                    status, detail = "FAIL", str(error)
                record("numeric:" + rid, status, detail, path=path, evidence_paths=sorted(evidence),
                       unit=rule.get("unit"), **metadata)
                continue
            if not item or item.get("question_id") != qid or item.get("kind") not in ("csv", "json"):
                raise ValueError(f"invalid check question/output: {rid}")
            try:
                status, detail = evaluate(rule, item, safe_file(root, path), read_json)
            except (ValueError, TypeError, KeyError, OSError, DecimalException, csv.Error) as error:
                status, detail = "FAIL", str(error)
            record("numeric:" + rid, status, detail, path=path, unit=rule.get("unit"), **metadata)
        for qid, rid in sorted(required_checks.keys() - matched_checks):
            record("numeric:" + rid, "NOT_TESTED", "required runtime check missing", question_id=qid)
        for qid in sorted(questions - checked_questions):
            record("checks:" + qid, "NOT_TESTED", "no checks declared", question_id=qid)
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        record("p0_contract", "FAIL", str(error))
    statuses = {check["status"] for check in results}
    status = next((state for state in ("FAIL", "NOT_TESTED", "NEEDS_REVIEW") if state in statuses), "PASS")
    return {"status": status, "checks": results, "detail": "Coverage is declared mapping, not proof of problem interpretation or mathematical correctness."}


def read_rows(item, path, read_json):
    if item["kind"] == "csv":
        with path.open(encoding="utf-8-sig", newline="") as stream:
            yield from csv.DictReader(stream)
    else:
        value = read_json(path)
        yield from value if isinstance(value, list) else [value]


def evaluate(rule, item, path, read_json):
    fields = {field["name"]: field["unit"] for field in item["fields"]}
    unit = rule.get("unit")
    kind = rule.get("type")
    if kind == "range":
        columns = [rule.get("column")]
        if "min" not in rule and "max" not in rule:
            raise ValueError("range needs min or max")
        low = number(rule["min"]) if "min" in rule else None
        high = number(rule["max"]) if "max" in rule else None
        if low is not None and high is not None and low > high:
            raise ValueError("invalid range")
    elif kind in ("linear", "step"):
        if kind == "step":
            columns = [rule.get("column")]
            if "target" not in rule:
                raise ValueError("step needs target")
        else:
            terms = rule.get("terms")
            if not isinstance(terms, list) or not terms or rule.get("operator") not in ("eq", "le", "ge"):
                raise ValueError("invalid linear check")
            columns = [term["column"] for term in terms]
            coefficients = [number(term["coefficient"]) for term in terms]
        target, tolerance = number(rule["target"]), number(rule.get("tolerance", 0))
        if tolerance < 0:
            raise ValueError("negative tolerance")
    else:
        raise ValueError("unsupported numeric check")
    if not isinstance(unit, str) or not unit or any(column not in fields or fields[column] != unit for column in columns):
        raise ValueError("check columns/unit do not match expected output")
    rows = list(read_rows(item, path, read_json))
    if not rows or (kind == "step" and len(rows) < 2):
        raise ValueError("no rows to check")
    previous = None
    for index, row in enumerate(rows, 1):
        if kind == "range":
            actual = number(row[columns[0]])
            ok = (low is None or actual >= low) and (high is None or actual <= high)
            expected = f"min={low}, max={high}"
        elif kind == "step":
            current = number(row[columns[0]])
            if previous is None:
                previous = current
                continue
            actual, previous = current - previous, current
            ok = abs(actual - target) <= tolerance
            expected = f"step={target}, tolerance={tolerance}"
        else:
            actual = sum((number(row[col]) * coefficient for col, coefficient in zip(columns, coefficients)), Decimal(0))
            operator = rule["operator"]
            ok = {"eq": abs(actual - target) <= tolerance, "le": actual <= target + tolerance,
                  "ge": actual >= target - tolerance}[operator]
            expected = f"{operator} {target}, tolerance={tolerance}"
        if not ok:
            return "FAIL", f"data row {index}: actual={actual} {unit}; expected {expected}"
    return "PASS", f"{len(rows)} row(s) checked; unit={unit}"
