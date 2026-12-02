"""问题一：附件1完整轨迹的固定周期识别。"""
from __future__ import annotations

import common

FILES = [f"附件1/A{i}.csv" for i in range(1, 6)]


def solve_one(relname: str):
    data = common.load_trajectories(relname)
    geom = common.infer_geometry(data)
    events = common.extract_events(data, geom)
    model = common.fit_cycle(events)
    return {
        "file": relname,
        "name": relname.split("/")[-1].split(".")[0],
        "geom": geom,
        "geometry": {
            "stop_point": [round(v, 3) for v in geom["stop_point"]],
            "u": [round(v, 4) for v in geom["u"]],
        },
        "model": model,
        "events": events,
    }


def main():
    solutions = [solve_one(name) for name in FILES]
    rows = []
    payload = {"question": 1, "method": "停车线穿越事件 + 相位分类穷举", "intersections": {}}
    for sol in solutions:
        m = sol["model"]
        rows.append([
            sol["name"], m["red"], m["green"], m["cycle"], m["errors"], m["n_events"],
            m["error_rate"], m["second_cycle"], m["second_error_rate"],
            sol["geometry"]["stop_point"][0], sol["geometry"]["stop_point"][1],
        ])
        payload["intersections"][sol["name"]] = {
            "red": m["red"], "green": m["green"], "cycle": m["cycle"],
            "green_phase": m["phase"], "errors": m["errors"],
            "n_events": m["n_events"], "geometry": sol["geometry"],
            "green_onsets": m["green_onsets"][:8],
        }
    common.write_csv(
        "result1.csv",
        ["路口", "红灯时长(秒)", "绿灯时长(秒)", "周期(秒)", "错分事件数", "事件数",
         "错分率", "次优周期(秒)", "次优错分率", "停止线X(米)", "停止线Y(米)"],
        rows,
    )
    common.write_json("q1.json", payload)
    for sol in solutions:
        m = sol["model"]
        print(f"{sol['name']}: C={m['cycle']}s R={m['red']}s G={m['green']}s "
              f"err={m['errors']}/{m['n_events']}")
    return solutions


if __name__ == "__main__":
    main()
