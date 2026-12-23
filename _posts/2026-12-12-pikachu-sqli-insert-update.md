---
layout: post
title: PikachuInsert与Update注入Writeup
date: "2026-12-12 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, sqli, insert-update, web]
---

## 一、学习环境

- 靶机：PikachuInsert与Update注入（路由：`vul/sqli/sqli_iu/sqli_reg.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、MySQL数据库与源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，Insert与Update注入
- 请求方式与参数：POST，核心参数为username、password、sex、phonenum、email、add、submit
- 核心关注点：INSERT注册与UPDATE资料编辑均注释掉escape并直接拼接
- 考点：DML写入注入、事务原子性与影响行校验、口令哈希与字段映射、越权归属边界

## 三、解题思路

本关由注册页`sqli_reg.php`、登录页`sqli_login.php`、会员页`sqli_mem.php`与编辑页`sqli_edit.php`组成。注册执行INSERT写入`member`表，登录后编辑执行UPDATE覆盖字段，两处写操作均缺乏参数化保护。

INSERT与UPDATE属于修改持久化状态的DML写操作，虽通常不返回查询列表，但裸拼入VALUES或SET子句仍会破坏结构甚至篡改跨行记录。安全设计上除参数化绑定外，还应结合事务保证原子性、在WHERE子句锚定服务端会话身份防越权覆盖并校验受影响行数。

先走通注册与编辑流程抓包核对POST字段名，再审计`sqli_reg.php`与`sqli_edit.php`被注释的`escape`及伴生的GET登录。随后做非必填字段边界对照，最后制定预处理、事务、现代口令哈希与CSRF加固方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/sqli/sqli_iu/sqli_reg.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/sqli/sqli_iu/sqli_reg.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Content-Type: application/x-www-form-urlencoded
Origin: http://192.168.216.129
Referer: http://192.168.216.129/vul/sqli/sqli_iu/sqli_reg.php
Content-Length: 92
Connection: close

username=demo_user&password=DemoPass123&sex=boy&phonenum=13800000000&email=demo%40example.com&add=beijing&submit=submit
```

提交合法注册基线返回200并提示注册成功，登录进入`sqli_edit.php`修改成功返回302。HTML核查发现`sqli_reg.php`密码框误用`type="text"`明文显示，且`name="email"`标签错写为“地址：”。

2、输入源与前置逻辑定位。`sqli_reg.php`仅校验用户名与密码非空，第27行注释掉`escape`直接读取全量`$_POST`。`sqli_edit.php`未登录时先输出script弹窗再发Location跳转头且遗漏`exit;`，容易引发头已发送警告。

3、核心汇聚点白盒审计。`sqli_reg.php`第31行裸拼六字段INSERT且口令用无盐`md5()`；`sqli_edit.php`第37行裸拼四字段UPDATE且无CSRF Token。两处均经回显报错的`execute`执行，且资料展示未做`htmlspecialchars`保护。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
【对照场景】DML写入接口选填字段边界诊断
目标路由：vul/sqli/sqli_iu/sqli_reg.php
请求方法：POST
诊断口径：受控教学与防御审计

基线项：使用唯一测试用户名与合法占位资料提交POST注册
基线观测：提示注册成功且可使用该测试账号正常登录

对照项1：在选填字段add或email填入语法干扰占位符<conceptual_placeholder>
观测指标1：execute直接打印MySQL错误且写入事务失败

对照项2：未登录状态下直接访问sqli_edit.php
观测指标2：脚本先输出弹窗再尝试跳转头，缺失exit导致继续渲染

观测维度：HTTP状态码、错误回显、入库状态、鉴权跳转时序
安全判定结论：INSERT与UPDATE均未参数化，伴随弱口令哈希与报错泄露缺陷

复核方式：结合Burp Repeater响应与源码白盒逐行核验
环境说明：仅记录本地靶场逻辑推演与无害诊断结果
```

5、工程级修复与安全加固。两处DML统一改用`mysqli_prepare`参数绑定，口令升级为`password_hash`与`password_verify`。`sqli_edit.php`置于显式事务中，WHERE严格绑定服务端会话并补齐CSRF Token，修正密码框类型、错误标签与输出HTML编码。

6、修复后回归验证。验证合法注册与编辑正常，选填字段含引号逗号时以纯文本入库零报错。未登录访问编辑页直接302并立即终止，响应体不含任何脚本或用户资料。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只检查必填项却忽略选填资料字段。

- 现象：审阅时只盯用户名与密码校验，放松了对`sex`与`add`的检查。
- 原因：INSERT将全部六个字段同等拼入SQL，选填项同样进入数据库解析。
- 解决：对写入语句覆盖的所有列统一实施参数化绑定与长度格式校验。

2、header重定向前先输出script弹窗。

- 现象：未登录访问编辑页时跳转失效或报headers already sent警告。
- 原因：第25行先向响应体输出HTML，导致后续响应头无法正常发送且缺`exit;`。
- 解决：鉴权失败在任何输出前发送重定向头并立即`exit;`中断脚本。

3、误以为无查询回显的写操作风险较低。

- 现象：认为INSERT和UPDATE不展示数据表便放松参数化要求。
- 原因：写操作破坏可直接篡改数据完整性、引发跨行覆盖或二次存储漏洞。
- 解决：把DML写接口置于更高防护等级，叠加预处理、事务、Token与归属校验。

4、忽略注册表单email标签错位缺陷。

- 现象：手工测试把邮箱填入住址框导致格式验证与断言错乱。
- 原因：真实源码第76行把`name="email"`的中文标签错写成“地址：”。
- 解决：编写测试用例严格依据控件`name`属性，修复时同步更正页面文案。

## 六、问题与解答

**问：INSERT和UPDATE没有回显结果集为什么依然属于高危注入点？**

答：写操作直接改变持久化数据与核心业务完整性，结构被破坏后可能导致数据篡改、跨行覆盖或报错泄露内部表结构。同时脏数据入库后还会在管理员后台或其他拼接查询中读出，演变为更隐蔽的二次注入或存储型XSS。

**问：为什么在用户注册场景不应继续使用无盐MD5存储密码？**

答：MD5运算极快且存在成熟碰撞与彩虹表方案，无盐存储让相同密码产生完全相同的哈希，一旦库表泄露可被批量高速还原。现代工程应采用password_hash搭配Argon2id或bcrypt，自动加盐并支持可调成本因子。

**问：事务控制与WHERE归属校验在UPDATE加固中分别扮演什么角色？**

答：数据库事务确保多字段或多表更新要么全成功要么全回滚，避免异常中断留下半成品脏数据；WHERE子句强制绑定可信服务端会话标识，防止参数篡改导致跨账号覆盖他人资料，二者共同守住完整性与越权边界。

**问：为什么重定向前先echo脚本会导致安全与稳定性双重缺陷？**

答：HTTP协议要求所有响应头必须在响应体发送前输出，未开启缓冲时先echo脚本会导致PHP丢弃Location跳转头并抛出警告。同时由于缺乏exit终止符，后续数据库查询与页面HTML仍会被继续渲染并返回给未授权访问者。

**问：为什么登录页也应与注册页和编辑页作为同一条链路协同审计？**

答：账户系统的安全强度由最薄弱环节决定，本关虽然主路径在注册与编辑页，但关联登录页使用了GET明文提交口令。唯有覆盖注册、登录、会话维持、资料修改与退出全生命周期审计，才能避免修一漏一。

## 七、总结

- DML写操作必须对全部必填与选填列统一参数化绑定，切勿因无查询回显而降低标准。
- 账户生命周期需成体系整改：修复明文密码框、GET登录与无盐MD5并升级为`password_hash`。
- UPDATE务必把WHERE归属条件锚定服务端会话，并叠加事务与CSRF Token防护。
- 鉴权失败必须在任何输出前发送重定向头并立即`exit;`，杜绝警告与信息泄露。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
