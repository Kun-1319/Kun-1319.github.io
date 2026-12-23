---
layout: post
title: PikachuCSRF TokenWriteup
date: "2026-12-11 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, csrf, token, web]
---

## 一、学习环境

- 靶机：PikachuCSRF Token
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129

## 二、题目信息

- 平台：Pikachu
- 题型：Web，CSRF Token
- 考点：防伪造Token、会话绑定、状态验证

## 三、解题思路

服务端可以在表单中提供专门的Token，提交操作时核验这项信息。

Token机制通过服务器可信状态帮助判断请求是否来自预期的业务流程，其安全性依赖随机性、范围和验证方式。

## 四、解题步骤

1、确认练习场景。根据官方关卡目录找到CSRF Token，理解页面提供的功能以及需要保护的数据。

2、分析安全逻辑。审查Token生成、会话关联、有效期和服务端比较逻辑，确认失败时业务不执行。

3、设计修复验证。使用虚构数据检查修复后的预期行为。

```text
示例：单元测试中的无效表单Token
预期：安全校验失败，业务数据保持原值
```

4、完善防护。采用框架实现的CSRF保护，安全管理Token并覆盖所有状态修改接口。同时通过正常输入确认原功能仍可使用。本题依据公开资料整理，示例为修复验证的预期结果。

## 五、踩坑记录

1、Token只展示未检查。

- 现象：表单带有Token但业务处理未核验。
- 原因：生成和验证机制不完整。
- 解决：服务端强制验证并拒绝异常状态。

2、Token泄露到日志。

- 现象：日志保存完整安全凭据。
- 原因：记录内容缺乏脱敏规则。
- 解决：日志只记录检查结果和必要标识。

3、会话更换后状态混乱。

- 现象：旧表单无法正常关联新会话。
- 原因：Token生命周期没有明确定义。
- 解决：根据框架策略刷新并提示用户重新操作。

## 六、问题与解答

**问：CSRF Token是密码吗？**

答：它是安全状态凭据，但不用于独立验证用户身份。

**问：Token必须每次都更新吗？**

答：根据框架的会话或请求级策略设计。

**问：有SameSite还需要Token吗？**

答：应结合业务场景使用多层保护。

## 七、总结

- 本题要理解防伪造Token。
- 服务端强制验证并拒绝异常状态。
- 日志只记录检查结果和必要标识。
- 采用框架实现的CSRF保护，安全管理Token并覆盖所有状态修改接口。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPCSRF防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
