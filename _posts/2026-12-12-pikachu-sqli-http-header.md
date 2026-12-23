---
layout: post
title: PikachuHTTP Header注入Writeup
date: "2026-12-12 11:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, sqli, http-header, web]
---

## 一、学习环境

- 靶机：PikachuHTTP Header注入（路由：`vul/sqli/sqli_header/sqli_header.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，HTTP Header注入
- 请求方式与参数：GET，核心参数为User-Agent、Accept请求头及Cookie中ant数组
- 核心关注点：HTTP请求头与Cookie未转义直接拼入INSERT和鉴权SELECT
- 考点：HTTP请求头不可信边界、Cookie鉴权注入、日志入库风险、HTML输出编码

## 三、解题思路

本关在`sqli_header_login.php`登录后下发`ant`数组Cookie，跳转`sqli_header.php`时自动采集IP、`User-Agent`、`Accept`与远程端口写入`httpinfo`表并回显，演示请求头与Cookie同样是可控不可信输入。

开发者常误把`$_SERVER`里的HTTP头与`$_COOKIE`视为可信元数据，实际上客户端代理可随意篡改这些字节。若未经参数化直接拼入访问日志INSERT或`check_sqli_login`鉴权SELECT，便会突破SQL边界并可能连带引发XSS。

先完成登录抓包记录Set-Cookie及目标请求头，再联读`sqli_header.php`、`sqli_header_login.php`与`check_sqli_login`。在Repeater对请求头做无害对照后，统一重构鉴权、日志写入与HTML输出三条链路。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/sqli/sqli_header/sqli_header.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/sqli/sqli_header/sqli_header.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Accept-Encoding: gzip
Referer: http://192.168.216.129/vul/sqli/sqli_header/sqli_header_login.php
Cookie: ant[uname]=admin; ant[pw]=<sha1_md5_hash>
Upgrade-Insecure-Requests: 1
Connection: close
```

携带有效Cookie访问返回200并将采集到的四个字段回显在页面且写入`httpinfo`表。头部或Cookie包含语法干扰符时会直接触发`execute`回显MySQL报错。

2、输入源与前置逻辑定位。`check_sqli_login`读取未经转义的`$_COOKIE["ant"]`直接拼入`users`表查询且跳转缺`exit;`。`sqli_header.php`第28至31行注释掉了对请求头的`escape`，登录页还直接把原始用户名写入明文Cookie。

3、核心汇聚点白盒审计。第41行裸拼INSERT写入`httpinfo`表，第78至81行又把请求头与IP原样回显HTML缺少`htmlspecialchars`。退出逻辑仅清客户端Cookie而无服务端会话销毁机制。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
【对照场景】HTTP请求头与Cookie不可信边界诊断
目标路由：vul/sqli/sqli_header/sqli_header.php
请求方法：GET
诊断口径：受控教学与防御审计

基线项：保持有效Cookie并将User-Agent设为自定义标识DemoClient/1.0
基线观测：返回200并准确回显新标识且正常记录日志

对照项1：在User-Agent或Accept中放入诊断占位符<conceptual_placeholder>
观测指标1：execute输出MySQL语法错误，证实头部值直接参与SQL解析

对照项2：篡改Cookie中ant参数格式重新发起请求
观测指标2：鉴权查询同样触发SQL异常或进入未授权跳转分支

观测维度：HTTP状态码、回显转义状态、数据库报错、日志写入结果
安全判定结论：HTTP请求头与Cookie均缺参数化隔离，回显亦缺乏HTML编码

复核方式：结合Burp Repeater响应与源码白盒逐行核验
环境说明：仅记录本地靶场逻辑推演与无害诊断结果
```

5、工程级修复与安全加固。废弃Cookie存明文用户名与口令哈希的做法，迁移为服务端托管的高熵随机Session（开启`HttpOnly`、`Secure`与`SameSite=Lax`）。将日志INSERT与鉴权SELECT全部改为预处理绑定并截断超长头部，回显统一做`htmlspecialchars`编码并关闭报错输出。

6、修复后回归验证。传入含引号与尖括号的请求头时应返回200零报错、纯文本入库且HTML已实体化转义。篡改认证Cookie应直接302跳转登录页并立即终止，不含任何敏感内容。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、只检查表单字段而忽略HTTP头与Cookie。

- 现象：见页面无GET或POST业务参数便误判不可能存在注入风险。
- 原因：审计日志、风控埋点与自定义鉴权常静默读取头部与Cookie入库。
- 解决：把`$_SERVER["HTTP_*"]`与`$_COOKIE`列入同等级不可信输入清单。

2、误信登录处转义后Cookie便安全可信。

- 现象：看到登录脚本调了`escape`就认定Cookie里的用户名无害。
- 原因：Cookie存在客户端可随时篡改重放，且实际写入的是原始POST值。
- 解决：绝不信任客户端存储的身份与哈希，统一使用服务端随机Session ID。

3、未截断超长User-Agent引发日志异常。

- 现象：参数化后遇超长头部仍触发字段截断报错或日志表膨胀。
- 原因：HTTP请求头长度较宽松，直接写入定长数据库列易超出限制。
- 解决：入库前按列宽截断并优先采用异步结构化日志管道。

4、修复SQL后漏掉Header回显伴生XSS。

- 现象：只修INSERT语句却忽视第79至80行原样打印请求头文本。
- 原因：访客信息或管理后台回显请求头未编码极易被注入脚本。
- 解决：所有展示到HTML的请求头与日志字段统一做上下文编码。

## 六、问题与解答

**问：为什么HTTP请求头和Cookie必须等同于GET和POST看待？**

答：HTTP报文完全由客户端构造发出，浏览器仅是代普通用户填充了常见头部与Cookie。任何人通过代理或命令行都能任意篡改字节内容，服务端没有任何理由将其视作比表单字段更可信的数据。

**问：在Cookie里存sha1(md5(password))作为凭证有何风险？**

答：该自制无状态凭证把口令派生摘要长期留在客户端且无法在服务端主动吊销。一旦泄露即可被长期冒用，加之本关服务端还将其裸拼进SQL导致认证绕过风险，必须改为高熵随机Session ID。

**问：反向代理场景下读取客户端真实IP应注意什么安全边界？**

答：直连时REMOTE_ADDR来自TCP连接包头较难伪造；但部署代理后若无条件采信X-Forwarded-For最左侧地址，客户端即可随意伪造IP污染审计日志或绕过白名单，必须仅在可信代理IP范围内按层级解析。

**问：为什么访问头审计日志建议与核心业务数据库解耦存储？**

答：请求头日志写入频繁且内容噪声大，若同步直插核心业务库并共用同一账号权限，异常或超长流量会直接拖慢核心业务并放大暴露面。工程最佳实践是通过异步管道将脱敏访问日志投递到独立的结构化日志平台。

**问：为什么sqli_header.php同时属于注入与认证设计缺陷典型案例？**

答：该页面把鉴权凭证放进可篡改Cookie又未预处理查询，同时把不可信请求头裸拼入库并原样回显HTML。这警示安全审计必须把认证机制、辅助日志与展示页面作为一个整体视角统筹排查。

## 七、总结

- `$_SERVER["HTTP_*"]`、`$_COOKIE`与表单参数同属不可信域，严禁直接拼接SQL。
- 客户端Cookie不得存放用户名或口令派生哈希，须迁移为服务端随机Session。
- 本关叠加鉴权注入、日志写入注入与回显XSS，审计须覆盖登录到展示全链路。
- 辅助访问日志应截断限长、静默容错并与核心业务库实现权限及存储分离。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
