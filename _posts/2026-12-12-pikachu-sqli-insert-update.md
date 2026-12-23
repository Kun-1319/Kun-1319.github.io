---
layout: post
title: PikachuInsert与Update注入Writeup
date: "2026-12-12 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, sqli, insert-update, web]
---

## 一、学习环境

- 靶机：PikachuInsert与Update注入
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129

## 二、题目信息

- 平台：Pikachu
- 题型：Web，Insert与Update注入
- 考点：DML写入安全、INSERT/UPDATE、参数化写入

## 三、解题思路

注册和资料编辑页面会把用户名、邮箱等表单数据写入数据库的新记录或已有记录。

写入类语句如果直接拼接表单值，不仅可能导致查询逻辑破坏，还可能意外篡改其他字段或批量更新记录。

## 四、解题步骤

1、确认练习场景。根据官方关卡目录找到Insert与Update注入，理解页面提供的功能以及需要保护的数据。

2、分析安全逻辑。逐一检查注册、创建和资料更新接口的INSERT与UPDATE语句，确认所有字段值均通过参数绑定且字段名固定。

3、设计修复验证。使用虚构数据检查修复后的预期行为。

```text
示例：更新测试资料备注：学习记录更新
预期：仅修改当前测试账号的备注字段，其余列保持不变
```

4、完善防护。对所有INSERT和UPDATE值使用参数化绑定，并使用明确列名清单。同时通过正常输入确认原功能仍可使用。本题依据公开资料整理，示例为修复验证的预期结果。

## 五、踩坑记录

1、只审查SELECT查询。

- 现象：读取接口已修复，注册和编辑接口仍拼接SQL。
- 原因：安全检查忽略了数据写入路径。
- 解决：审计覆盖SELECT、INSERT、UPDATE、DELETE全部语句。

2、直接把表单键名映射到列名。

- 现象：允许外部参数意外指定敏感字段。
- 原因：缺乏服务端允许修改的字段白名单。
- 解决：仅从白名单字段构造更新集合，禁止批量自动绑定。

3、错误分支输出SQL原文。

- 现象：写入失败时页面显示完整语句和表结构。
- 原因：异常未经过脱敏处理。
- 解决：返回通用失败提示，详情仅写入内部审计日志。

## 六、问题与解答

**问：写入语句为什么也会存在注入风险？**

答：只要外部数据与SQL语法拼接，任何语句类型都可能被破坏结构。

**问：为什么不能允许用户传入全部列名？**

答：防止攻击者或误操作修改权限标志、余额等敏感字段。

**问：如何确认更新只影响目标记录？**

答：在WHERE条件中绑定当前会话归属的主键并校验影响行数。

## 七、总结

- 本题要理解DML写入安全。
- 审计覆盖SELECT、INSERT、UPDATE、DELETE全部语句。
- 仅从白名单字段构造更新集合，禁止批量自动绑定。
- 对所有INSERT和UPDATE值使用参数化绑定，并使用明确列名清单。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
