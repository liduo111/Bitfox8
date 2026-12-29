# Working on Bitfox 8 · 协作流程

[中文项目维护实战](guides/project-management.zh-CN.md) · [Testing commands](guides/verification.md) · [Roadmap](ROADMAP.md)

## One change a reviewer can verify

Describe the observable result and the behavior that must stay intact. The [program loader](guides/isa65.md) started with a request like this one.

> Load two programs from a test bench without rebuilding the CPU. When an upload stops midway, the previous program must still boot. Keep all six existing cartridges playable.

For a nontrivial change, use an [issue](https://github.com/liduo111/Bitfox8/issues/new/choose) to agree on the outcome. A typo can go straight to a documentation branch. Start a short-lived branch from current main and keep unrelated experiments separate.

~~~sh
git switch main
git pull --ff-only
git switch -c feat/program-loader
# Implement the change and its test, then review exactly what is staged.
git status --short
git diff
~~~

Choose commands from the [test matrix](guides/verification.md). For new hardware behavior, add a directed scenario that fails on the old design. For a changed picture, explain why and compare the first differing sample before accepting a new reference capture.

Open a pull request with the result, evidence, limits and rollback path. Review the changed files and the four Verify jobs (replay, workbench, rtl and b32). Merge after the intended behavior and unchanged contracts are accounted for. Keep a link to the pull request in the relevant issue.

## Document the right thing once

| When something changes | Where it belongs |
|---|---|
| A defect, implementation detail or experiment | Issue, commit and pull request |
| CPU behavior, register map or interfaces | Architecture notes and matching tests |
| Fox syntax, instructions or image format | [Language guide](guides/fox.md), [CPU specification](guides/isa65.md), compiler and CLI regressions |
| Commands or prerequisites | Verification guide and affected examples |
| User-visible behavior | Unreleased section of the changelog |
| First-run experience, available capabilities or public numbers | Both READMEs and any affected screenshots |
| A possible future feature | Roadmap, marked as proposed |
| A stable, tested delivery | Tag and GitHub Release with artifacts and limitations |

For a release, run a clean verification, inspect the actual hosted demo and confirm which artifacts correspond to the commit. Move the unreleased changes into the version entry. Create a new tag on the reviewed commit. Keep previous release assets intact.

## 中文速览

一次改动回答一个可验证的问题。小修可以直接开分支，有接口变化时先约定验收条件。改完后查看差异，运行对应测试，把关键证据放进 PR。只在对外介绍、入口、用法或公开数字变化时同步更新双语首页。普通修复写入版本记录即可。

请勿提交凭据、本机路径、编辑器缓存、未经授权的材料或公司内部数据。开发板未实测的功能要注明验证范围。
