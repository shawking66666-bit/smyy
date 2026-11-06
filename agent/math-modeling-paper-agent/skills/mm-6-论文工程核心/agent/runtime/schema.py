"""轻量 JSON Schema 校验器。

只实现本智能体契约用到的关键字，避免引入 jsonschema 依赖。
支持 $ref、type、required、properties、additionalProperties、items、enum、const、
min/max、pattern、anyOf/oneOf/allOf/not。
"""

from __future__ import annotations

import re

_TYPES = {
    "object": dict,
    "array": list,
    "string": str,
    "number": (int, float),
    "integer": int,
    "boolean": bool,
    "null": type(None),
}


def _type_ok(value, expected: str) -> bool:
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "boolean":
        return isinstance(value, bool)
    py = _TYPES.get(expected)
    return py is not None and isinstance(value, py)


def _resolve(ref: str, root: dict):
    if not ref.startswith("#/"):
        raise ValueError(f"仅支持本地 $ref: {ref}")
    node = root
    for part in ref[2:].split("/"):
        part = part.replace("~1", "/").replace("~0", "~")
        node = node[part]
    return node


def _validate(value, schema: dict, root: dict, path: str, errors: list[str]) -> None:
    if not isinstance(schema, dict):
        return

    if "$ref" in schema:
        _validate(value, _resolve(schema["$ref"], root), root, path, errors)
        return

    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: 应等于 {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: 应属于 {schema['enum']!r}")

    if "type" in schema:
        expected = schema["type"]
        candidates = expected if isinstance(expected, list) else [expected]
        if not any(_type_ok(value, t) for t in candidates):
            errors.append(f"{path}: 类型应为 {expected}，实际 {type(value).__name__}")
            return

    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                errors.append(f"{path}: 缺少必需字段 {key}")
        props = schema.get("properties", {}) or {}
        for key, item in value.items():
            if key in props:
                _validate(item, props[key], root, f"{path}.{key}", errors)
            else:
                extra = schema.get("additionalProperties", True)
                if extra is False:
                    errors.append(f"{path}: 不允许的字段 {key}")
                elif isinstance(extra, dict):
                    _validate(item, extra, root, f"{path}.{key}", errors)

    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            errors.append(f"{path}: 元素数不得少于 {schema['minItems']}")
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            errors.append(f"{path}: 元素数不得超过 {schema['maxItems']}")
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            for idx, item in enumerate(value):
                _validate(item, item_schema, root, f"{path}[{idx}]", errors)

    if isinstance(value, str):
        if "minLength" in schema and len(value) < schema["minLength"]:
            errors.append(f"{path}: 长度不得少于 {schema['minLength']}")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            errors.append(f"{path}: 长度不得超过 {schema['maxLength']}")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errors.append(f"{path}: 不匹配模式 {schema['pattern']}")

    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path}: 不得小于 {schema['minimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path}: 不得大于 {schema['maximum']}")
        if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
            errors.append(f"{path}: 必须大于 {schema['exclusiveMinimum']}")

    if "allOf" in schema:
        for sub in schema["allOf"]:
            _validate(value, sub, root, path, errors)
    if "anyOf" in schema:
        branch_errors = []
        for sub in schema["anyOf"]:
            errs: list[str] = []
            _validate(value, sub, root, path, errs)
            if not errs:
                branch_errors = []
                break
            branch_errors.extend(errs)
        if branch_errors:
            errors.append(f"{path}: 不满足 anyOf 任一分支")
    if "oneOf" in schema:
        matches = 0
        for sub in schema["oneOf"]:
            errs: list[str] = []
            _validate(value, sub, root, path, errs)
            if not errs:
                matches += 1
        if matches != 1:
            errors.append(f"{path}: oneOf 命中 {matches} 个分支，应为 1")
    if "not" in schema:
        errs: list[str] = []
        _validate(value, schema["not"], root, path, errs)
        if not errs:
            errors.append(f"{path}: 命中了禁止模式")


def validate(instance, schema: dict) -> list[str]:
    errors: list[str] = []
    _validate(instance, schema, schema, "$", errors)
    return errors
