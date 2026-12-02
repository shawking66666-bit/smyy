"""问题三：周期变化检测与新旧周期估计。"""
from __future__ import annotations

import common

FILES = [f"附件3/C{i}.csv" for i in range(1, 7)]
BLOCK = 1800
CHANGE_THRESHOLD = 15  # 秒：前后半段平均绿灯时长差


def nearest_green_onset(phi, cycle, target):
    """返回距离 target 最近的绿灯起点（以 new 模型相位计）。"""
    k = (target - phi) // cycle
    candidates = [phi + k * cycle, phi + (k + 1) * cycle]
    return min(candidates, key=lambda t: abs(t - target))


def main():
    payload = {
        "question": 3,
        "method": "固定周期假设检验 + 30分钟分块绿灯时长对比",
        "change_threshold_seconds": CHANGE_THRESHOLD,
        "intersections": {},
    }
    rows = []
    for name in FILES:
        data = common.load_trajectories(name)
        events = common.extract_events(data)
        global_model = common.fit_cycle(events, 60, 130)
        cycle = global_model["cycle"]
        blocks = []
        for k in range(4):
            lo, hi = k * BLOCK, (k + 1) * BLOCK
            sub = [e for e in events if lo <= e["reach"] < hi]
            fit = common.fit_fixed_cycle(sub, cycle)
            blocks.append({"start": lo, "end": hi, "n": len(sub), **fit})
        first_g = blocks[0]["green"]
        second_g = sorted(b["green"] for b in blocks[1:])[1]  # 后三块中位数
        changed = abs(first_g - second_g) >= CHANGE_THRESHOLD
        if changed:
            old = blocks[0]
            new = blocks[1]
            switch = nearest_green_onset(new["phase"], cycle, BLOCK)
            detect_delay = 2 * BLOCK - switch
            old_red, old_green = old["red"], old["green"]
            new_red, new_green = new["red"], new["green"]
            flag = "是"
        else:
            switch = "无"
            detect_delay = ""
            old_red, old_green = global_model["red"], global_model["green"]
            new_red, new_green = old_red, old_green
            flag = "否"
        key = name.split("/")[-1].split(".")[0]
        rows.append([
            key, old_red, old_green, switch, new_red, new_green, flag, cycle,
            detect_delay, round(first_g, 1), round(second_g, 1),
        ])
        payload["intersections"][key] = {
            "cycle": cycle,
            "global_green": global_model["green"],
            "global_red": global_model["red"],
            "changed": changed,
            "first_half_green": first_g,
            "second_half_green": second_g,
            "switch_time": switch,
            "detection_delay_seconds": detect_delay,
            "blocks": blocks,
            "global_errors": global_model["errors"],
            "n_events": len(events),
        }
    common.write_csv(
        "result3.csv",
        ["路口", "周期1红灯(秒)", "周期1绿灯(秒)", "周期切换时刻(秒)",
         "周期2红灯(秒)", "周期2绿灯(秒)", "是否变化", "公共周期(秒)",
         "识别延迟(秒)", "前半段平均绿灯(秒)", "后半段平均绿灯(秒)"],
        rows,
    )
    common.write_json("q3.json", payload)
    for row in rows:
        print(f"{row[0]}: 变化={row[6]} C={row[7]}s "
              f"旧 R/G={row[1]}/{row[2]} 新 R/G={row[4]}/{row[5]} 切换={row[3]}")
    return payload


if __name__ == "__main__":
    main()
