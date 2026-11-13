"""Numerical checks over declared, hash-verified simulation return files."""


TYPES = {"refinement", "threshold_crossing", "moving_profile"}


def check_simulation(rule, table, number):
    source = rule["path"]
    unit = rule["unit"]
    kind = rule["type"]
    if kind == "refinement":
        tolerance = number(rule["tolerance"])
        coarse_column, fine_column = rule["coarse"], rule["fine"]
        if tolerance < 0 or coarse_column == fine_column:
            raise ValueError("refinement requires distinct columns and a nonnegative tolerance")
        rows = table(source, {coarse_column: unit, fine_column: unit})
        max_error = None
        for coarse, fine in rows:
            error = abs(number(coarse) - number(fine))
            max_error = error if max_error is None else max(error, max_error)
        if max_error is None:
            raise ValueError("missing paired refinement samples")
        status = "PASS" if max_error <= tolerance else "FAIL"
        return status, f"maximum absolute difference {max_error} {unit}; tolerance {tolerance} {unit}"

    time, time_unit = rule["time_column"], rule["time_unit"]
    if kind == "threshold_crossing":
        threshold = number(rule["threshold"])
        max_step = number(rule["max_step"])
        start = number(rule["start"])
        if max_step <= 0:
            raise ValueError("max_step must be positive")
        previous_time = None
        previous_value = None
        hit = None
        for t, value in table(source, {time: time_unit, rule["maximum_column"]: unit}):
            t, value = number(t), number(value)
            if previous_time is None:
                if t != start:
                    raise ValueError("trajectory must start at the declared time")
            elif not 0 < t - previous_time <= max_step:
                raise ValueError(f"trajectory time gap {t - previous_time} at {t} {time_unit}")
            if hit is None and value < threshold:
                hit = (previous_time, previous_value, t, value)
            previous_time, previous_value = t, value
        if hit is None:
            raise ValueError(f"no threshold crossing; last time={previous_time}, last maximum={previous_value}")
        reported = list(table(rule["reported_path"], {rule["reported_column"]: time_unit}))
        if len(reported) != 1 or number(reported[0][0]) != hit[2]:
            raise ValueError(f"reported time must match first crossing {hit[2]} {time_unit}")
        if not rule["terminal_outputs"]:
            raise ValueError("threshold crossing needs at least one terminal output")
        for output in rule["terminal_outputs"]:
            last = None
            for (t,) in table(output["path"], {output["time_column"]: time_unit}, output.get("sheet"), terminal=True):
                last = number(t)
            if last != hit[2]:
                raise ValueError(f"{output['path']} ends at {last}, expected {hit[2]} {time_unit}")
        before = f"{hit[0]} {time_unit}: {hit[1]} {unit}; " if hit[0] is not None else "initial state already below threshold; "
        return "PASS", f"{before}{hit[2]} {time_unit}: {hit[3]} {unit}; strict threshold {threshold} {unit}"

    distance_unit = rule["distance_unit"]
    distance_columns = {name: number(distance) for name, distance in rule["distance_columns"].items()}
    if not distance_columns or min(distance_columns.values()) < 0:
        raise ValueError("moving profile needs nonnegative physical sampling distances")
    surface = rule["surface_column"]
    profile_fields = {time: time_unit, surface: unit, **dict.fromkeys(distance_columns, unit)}
    if len(profile_fields) != len(distance_columns) + 2:
        raise ValueError("time, surface and distance fields must be distinct")
    radius_fields = {rule["radius_time_column"]: time_unit, rule["radius_column"]: distance_unit,
                     rule["radius_surface_column"]: unit}
    if len(radius_fields) != 3:
        raise ValueError("radius evidence columns must be distinct")
    radii = {}
    for t, radius, value in table(rule["radius_path"], radius_fields):
        t, radius = number(t), number(radius)
        if t in radii or radius <= 0:
            raise ValueError(f"duplicate timestamp or nonpositive radius at {t} {time_unit}")
        radii[t] = (radius, number(value))
    tolerance = number(rule["surface_tolerance"])
    if tolerance < 0:
        raise ValueError("negative surface tolerance")
    previous_time = None
    count = 0
    for t, boundary, *values in table(source, profile_fields, rule.get("sheet")):
        t, boundary = number(t), number(boundary)
        if t not in radii or (previous_time is not None and t <= previous_time):
            raise ValueError(f"missing same-time radius or unsorted profile at {t} {time_unit}")
        radius, surface_value = radii[t]
        if abs(boundary - surface_value) > tolerance:
            raise ValueError(f"surface value disagrees with the boundary node at {t} {time_unit}")
        for (column, distance), value in zip(distance_columns.items(), values):
            if distance > radius:
                if value not in (None, ""):
                    raise ValueError(f"outside-domain column {column} must be empty at {t} {time_unit}")
            elif distance == radius:
                if abs(number(value) - boundary) > tolerance:
                    raise ValueError(f"{column} disagrees with the surface at {t} {time_unit}")
            else:
                number(value)
        previous_time = t
        count += 1
    if not count:
        raise ValueError("missing moving profiles")
    return "PASS", f"{count} profiles checked against same-time radius and boundary nodes"
