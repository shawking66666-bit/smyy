-- =====================================================================
-- 案例编号重排：p12 → p8（与星共舞 DWTS 落回空缺的 p8）
--
-- 背景：库里原本是 p1–p7、p9–p12 共 11 条，p8 空缺（2026-10-26 上午把 p8 的
-- 旧文件搬到了 D:\Desktop\smyy案例旧，DB 记录一并删除）。后来「与星共舞（DWTS）」
-- 作为新案例提交，后端按 max+1 分配成了 p12。DWTS 就是 2026 美赛 C 题，
-- 也就是原型题库里的 p8「舞动明星的数据洞察」，落回 p8 后封面/难度等内置资产天然对上。
--
-- ⚠ 本脚本分两阶段，**不要合并执行**。
--
-- ── 阶段 1（2026-10-27 已执行）──────────────────────────────────────
--   只改 proto_id，路径字段一律不动。
--   原因：服务器内容根上的真实目录当时还叫 p12/，路径先改会立刻全 404。
--   结果：案例管理里能看见 p8，五个板块内容正常读取（路径仍指 p12/）。
--
--     UPDATE smyy_outsourced_cases
--        SET proto_id = 'p8', updated_at = now()
--      WHERE proto_id = 'p12';
--
--   执行前已备份 smyy_outsourced_cases + entries 全量到
--   仓库 .tmp_case/backup_20261027.json（11 条案例 / 111 条 entries）。
--
-- ── 阶段 2（2026-10-27 已执行，本文件正文）──────────────────────────
--   把 DB 路径前缀 p12/ 全部改成 p8/，并把本地 public/cases/p8 从 245 补齐。
--   注意：改完后**服务器内容根必须也有 p8/ 目录**，否则 245 上的案例内容为空。
--   本地已通过「从 245 下载 p12 的文件 → 落到 public/cases/p8/」解决，
--   服务器侧仍需执行下面的目录复制（本仓库无法访问 245 磁盘）。
--
--   服务器动作（唯一剩余步骤）：
--     cd <SMYY_CASE_CONTENT_ROOT>
--     cp -a p12 p8
--     # 校验：http://<host>:8081/case-files/p8/guide/p12_dwts_guide_v1.html 应为 200
--
--   说明：已验证本地 public/cases/p8/result/p8_case_result_01_v4.html 与服务器
--   p12/result/p8_case_result_01_v4.html 的 MD5 完全一致（a6a2f5a0…），
--   即 p12/ 就是当年 p8/ 改名而来，内容无需重新上传，复制即可。
--
--   文件名里的 `p12_dwts_*` 前缀保持不动 —— 那只是文件名，不影响访问；
--   要一并改名就得同时重命名磁盘文件，风险大于收益。
--
-- 回滚（阶段 2 之后反悔）：
--   UPDATE smyy_outsourced_cases
--      SET proto_id = 'p12',
--          guide_files_json = replace(guide_files_json, 'p8/', 'p12/'),
--          code_files_json  = replace(code_files_json,  'p8/', 'p12/'),
--          result_files_json = replace(result_files_json, 'p8/', 'p12/'),
--          animation_segments_json = replace(animation_segments_json, 'p8/', 'p12/'),
--          attachment_files_json = replace(attachment_files_json, 'p8/', 'p12/')
--    WHERE proto_id = 'p8';
--   目录把 p8 复制回 p12 即可。
-- =====================================================================

BEGIN;

UPDATE smyy_outsourced_cases SET
    guide_file_name         = replace(guide_file_name,         'p12/', 'p8/'),
    animation_file_name     = replace(animation_file_name,     'p12/', 'p8/'),
    code_file_name          = replace(code_file_name,          'p12/', 'p8/'),
    result_file_name        = replace(result_file_name,        'p12/', 'p8/'),
    replay_file_name        = replace(replay_file_name,        'p12/', 'p8/'),
    guide_files_json        = replace(guide_files_json,        'p12/', 'p8/'),
    code_files_json         = replace(code_files_json,         'p12/', 'p8/'),
    result_files_json       = replace(result_files_json,       'p12/', 'p8/'),
    animation_segments_json = replace(animation_segments_json, 'p12/', 'p8/'),
    attachment_files_json   = replace(attachment_files_json,   'p12/', 'p8/'),
    updated_at              = now()
WHERE proto_id = 'p8';

COMMIT;

-- 校验（执行后手工跑一遍）：
--   SELECT proto_id, slug, title, guide_file_name, replay_file_name
--     FROM smyy_outsourced_cases
--    ORDER BY (regexp_replace(proto_id, '\D', '', 'g'))::int;
--   期望：p1…p11 连续，无 p12；p8 的路径全部以 p8/ 开头。
