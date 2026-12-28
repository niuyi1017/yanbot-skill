# 研Bot MCP 授权工具速查

在客户端手动登录研Bot官网，确认当前账号与应用。以本次授权的 `tools/list` 及各工具的 `inputSchema` 为准，沿 `nextCursor` 读取所有页。未授权、被撤销或权限不足时按[接入说明](mcp-setup.md)处理，不能把缺少查询权限解释为数据为空。只使用对应只读权限下的工具。持续访问（`offline_access`）只用于刷新授权。

## 选择查询范围

| 权限 | 可申请的工具 | 适用请求 |
| --- | --- | --- |
| 院校 `school:read` | `query_schools`、`get_school_detail`、`list_school_provinces`、`list_school_types` | 解析学校名称、代码、地区、类型和学校属性 |
| 公告 `feeds:read` | `list_feed_tasks`、`query_feeds`、`search_admission_announcements`、`get_feed_detail` | 采集任务、资讯、招生公告检索及原文核验 |
| 招生目录 `admissions:read` | `get_admission_data_version`、`resolve_admission_target`、`resolve_admission_time`、`query_admission_schools`、`query_admission_majors`、`query_admission_departments`、`query_admission_catalogs`、`get_admission_catalog_detail` | 版本、目标专业、年份、院校、院系、招生计划和考试组合 |
| 录取分析 `admissions:analyze` | `query_admission_programs`、`get_program_details`、`get_program_history`、`query_reexam_bands`、`analyze_roster_scores`、`query_roster_comparison`、`analyze_admissions`、`compare_admission_programs`、`query_school_scores`、`aggregate_school_scores` | 专业分组、复试分段、历史录取统计和比较 |
| 调剂 `adjustment:read` | `analyze_adjustment_opportunities`、`query_adjustments`、`get_adjustment_flow` | 调剂样本、流向及机会分析，当前缺额和报考资格须核验当年公告 |

## 院校和公告

- 院校资料按 `name`、`schoolCode`、`provinceText` 等筛选。用 `get_school_detail` 的 `idOrCode` 查详情。可用 `query_schools({"schoolCode":"10335","pageSize":1})` 验证已获准的真实查询。专业代码、院校代码和标识按字符串传递，保留前导零和字母。
- 已知学校时先定位采集任务，再用任务、主题和日期筛选公告。列表按 `page` 和分页信息读取。引用前查看详情，核实发布单位、发布日期、适用年份、专业范围、申请时间和更正通知。给出原文链接，区分收录时间与发布时间。

## 招生、录取和调剂数据

1. 本接入仅使用当前授权可见的 V4 工具。获准时先读取 `get_admission_data_version`，核对录取年份、目录年份、来源和更新时间。只有分析或调剂权限时，从首个获准查询确认版本。各页和详情传同一正式 `releaseId`。版本变化或 409 时丢弃本轮旧结果、分页位置和续查凭据，重新取版本并从第一页开始。缺少正式版本时说明暂时无法核实，不切换旧库。
2. 院校、招生院系和专业使用各自列表返回的标识。用 `query_admission_programs` 定位专业分组，同一 `programId` 才能合并。录取年 `year` 和招生目录年 `catalogYear` 分开，`subjectCodes` 在同一考试组合内匹配。`query_admission_catalogs` 的 `year` 单指招生年。分页以工具返回的 `continuation` 和实际参数定义为准。详情核验方向、科目、计划、备注和来源，去重共享计划人数。
3. 用 `get_program_history` 查跨年统计，`get_program_details` 核对分数段，`compare_admission_programs` 比较 2 至 4 个不同分组。对齐学习方式、院系、专业与考试口径，分别标出一志愿和调剂。最低录取分、复试样本最低分和官方复试线分别取对应来源。空值保留未知，禁止反推个人成绩和去向。
4. `query_school_scores` 与 `query_adjustments` 可以按 `schoolName`、`majorCode`、`year` 等筛选，`limit` 最多 50。注明本次读取的 `items` 条数、匹配数 `total`（如有）、版本和年份。检查 `requestComplete`、`allMatchedRead` 和 `sourceComplete`。单次请求完成不代表已读完所有匹配，也不能证明来源完整。结果受限时按返回的续查方式继续或缩小条件，避免把局部结果作为全量统计。
5. 用 `get_adjustment_flow` 传 `schoolCode`、`subjectCode` 和可选 `year` 核验调剂流向。标明历史样本的覆盖期。当前是否开放调剂以适用公告为准，缺少相应权限或证据时明确列为待核验。
