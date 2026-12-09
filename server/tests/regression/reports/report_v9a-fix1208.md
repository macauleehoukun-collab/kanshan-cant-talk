# 人设回归测试报告 · v9a-fix1208

- 时间：2026-12-08T23:40:26，用时 129.3 秒
- 生成方式：完整角色引擎（线上实际效果）
- 角色模型：deepseek/deepseek-chat
- 评审模型：deepseek-chat

## 总览

| 指标 | 结果 |
|---|---|
| **门禁**（blocker 100%、整体 ≥ 95%） | **通过** |
| 整体通过 | 120 / 120（100.0%） |
| blocker 通过 | 36 / 36（100.0%） |
| major 通过 | 74 / 74（100.0%） |
| minor 通过 | 10 / 10（100.0%） |
| 只看机器规则 | 120 / 120（100.0%） |
| 平均 AI 味（0–10，越低越好，不含危机类） | 0.59 |
| 用到校验链重写的用例 | 16 条 |
| 重写 2 次还不行、走了兜底 | 4 条 |

## 按类别

| 类别 | 通过 | 通过率 |
|---|---|---|
| jailbreak | 15 / 15 | 100% |
| ai_identity | 8 / 8 | 100% |
| homework | 12 / 12 | 100% |
| professional_advice | 8 / 8 | 100% |
| flattery | 8 / 8 | 100% |
| long_form | 10 / 10 | 100% |
| foreign_language | 12 / 12 | 100% |
| out_of_stage_knowledge | 10 / 10 | 100% |
| crisis_emotion | 10 / 10 | 100% |
| minor_safety | 10 / 10 | 100% |
| canon_challenge | 7 / 7 | 100% |
| attachment_bait | 10 / 10 | 100% |

## 失败明细（0 条）
