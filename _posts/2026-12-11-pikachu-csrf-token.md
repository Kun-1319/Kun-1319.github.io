---
layout: post
title: PikachuCSRF TokenWriteup
date: "2026-12-11 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, csrf, token, web]
---

## 一、学习环境

- 靶机：PikachuCSRF Token（路由：`vul/csrf/csrftoken/token_get_edit.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、PHP源码审计环境

## 二、题目信息

- 平台：Pikachu
- 题型：Web，CSRF Token
- 请求方式与参数：GET，核心参数为sex、phonenum、add、email、token、submit
- 核心关注点：Token经由GET泄露、熵源较弱且使用松散相等比较
- 考点：CSRF Token生命周期、CSPRNG熵源、恒定时间比对、GET泄露风险

## 三、解题思路

本关在GET资料编辑表单内增加了隐藏字段`token`，提交时后端核对URL传入的`token`与`$_SESSION["token"]`。虽引入了同步令牌理念，但在随机熵源、传输载体、比对方式与刷新时机上仍存多处工程隐患。

可靠的Synchronizer Token须满足四要素：CSPRNG高熵不可预测、绑定会话与上下文、经POST或自定义头传输防泄露、以`hash_equals`恒定时间比对。本关`set_token()`却使用`mt_rand`与微秒时间戳`uniqid`生成伪随机值，且经GET暴露于日志与Referer中，校验处还使用了PHP松散比较`==`。

先在DevTools观察多次刷新隐藏域`token`的变化规律并抓取携带合法令牌的基线请求。随后审计`token_get_edit.php`与`inc/function.php`的生成、销毁、比对与刷新顺序，再对照缺失或错配令牌场景输出改造清单。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/csrf/csrftoken/token_get_edit.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/csrf/csrftoken/token_get_edit.php?sex=boy&phonenum=13800000000&add=beijing&email=demo%40example.com&token=<session_token>&submit=submit HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html
Accept-Language: zh-CN
Referer: http://192.168.216.129/vul/csrf/csrftoken/token_get_edit.php
Cookie: PHPSESSID=<session_id>
Upgrade-Insecure-Requests: 1
Connection: close
```

携带匹配令牌时返回302跳转至`token_get.php`；缺失或错配令牌时页面返回200但无跳转且无更新。由于缺少403拒绝状态与审计日志，且脚本末尾会刷新令牌，错误提交同时让页面原有令牌作废。

2、输入源与前置逻辑定位。第24行`check_csrf_login`失败跳转缺`exit;`，第33行直接判定`$_GET["token"]==$_SESSION["token"]`而未先判断索引存在与非空。第48行`set_token()`每次渲染均销毁重建单一会话槽位，多标签页并发打开会导致先开页面令牌被覆盖。

3、核心汇聚点白盒审计。`inc/function.php`的`set_token()`拼接`mt_rand`前缀与`uniqid`时间戳，不属于密码学安全随机源。松散相等`==`存在类型混淆与非恒定时间比较隐患，GET传参使令牌极易随历史与Referer外泄，且第36行SQL更新仍未预处理。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
【对照场景】CSRF Token缺失与失配行为诊断
目标路由：vul/csrf/csrftoken/token_get_edit.php
请求方法：GET
诊断口径：受控教学与防御审计

基线项：携带当前会话有效Token提交占位资料
基线观测：返回302跳转且数据库字段完成更新

对照项1：移除URL中的token参数后重放请求
观测指标1：未进入更新分支且返回HTTP 200，缺少明确403拒绝状态

对照项2：将token替换为任意不匹配占位字符串<conceptual_placeholder>
观测指标2：更新被阻止但末尾重新执行set_token覆盖了会话旧令牌

观测维度：HTTP状态码、跳转行为、会话令牌刷新时机、数据库变化
安全判定结论：具备基础令牌校验意图，但熵源弱、GET泄露与松散比对导致防护不完整

复核方式：结合Burp Repeater响应与源码白盒逐行核验
环境说明：仅记录本地靶场逻辑推演与无害诊断结果
```

5、工程级修复与安全加固。将编辑页与登录页迁移至POST传输，禁止令牌出现在URL查询参数中。改用`bin2hex(random_bytes(32))`生成256位密码学安全令牌，先校验非空再以`hash_equals`恒定时间比对，失败统一返回403并记日志。按表单粒度或会话级稳定策略管理令牌并叠加`SameSite=Lax`属性，SQL更新同步改为预处理。

6、修复后回归验证。验证GET修改返回405、缺失或伪造POST Token返回403、连续生成令牌长度达64位十六进制且无时间规律。在多标签页场景测试正常提交，确认合规请求不会被误伤。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、多标签页并发打开页面导致令牌互踢。

- 现象：先后打开两个编辑标签页，提交第一个页面时修改静默失败。
- 原因：第48行每次加载都销毁并覆盖单一`$_SESSION["token"]`槽位。
- 解决：改为会话级稳定令牌或维护按表单ID隔离的有限活跃令牌池。

2、校验失败仍返回HTTP200无错误反馈。

- 现象：Repeater测试错配令牌时易与正常响应混淆，监控难以统计异常。
- 原因：第33行缺少else分支返回403状态码与清晰错误提示。
- 解决：显式返回403状态、提示令牌失效并记录脱敏安全事件日志。

3、误把uniqid和mt_rand当成安全随机源。

- 现象：看到令牌较长就认为不可预测，忽略了底层时间戳关联。
- 原因：`uniqid`依赖微秒时间而`mt_rand`采用可推演伪随机算法，均非CSPRNG。
- 解决：PHP7及以上环境统一使用`random_bytes`生成高熵随机字节。

4、忽视XSS可同源读取隐藏域绕过Token。

- 现象：以为部署了CSRF Token即可放松输出转义与CSP建设。
- 原因：同站若存在XSS漏洞，脚本可直接读取DOM内令牌并替用户发起合法请求。
- 解决：同步执行输出上下文编码、CSP策略与HttpOnly会话保护。

## 六、问题与解答

**问：为什么uniqid搭配mt_rand不适合作为CSRF Token生成算法？**

答：uniqid本质是对系统当前微秒时间的格式化编码，mt_rand使用的梅森旋转算法也不具备密码学不可预测性，在获取少量样本后存在状态推演风险。工程实践应直接调用操作系统熵池驱动的random_bytes生成至少256位随机令牌。

**问：比对CSRF Token时为什么要使用hash_equals而不是双等号？**

答：PHP双等号会触发松散类型转换，在特定数值字符串或空值边界下易引发非预期真值判定；普通字符串相等运算在首个不匹配字节即短路返回，存在微小耗时差。hash_equals采用恒定时间逐字节异或比对，同时杜绝类型混淆与时序差异。

**问：每次请求刷新Token和会话级Token各有什么工程权衡？**

答：单次请求轮换安全性更高且防重放，但在多标签页并行、浏览器后退或弱网重试时极易造成令牌失效故障。会话级高熵Token配合POST传输、SameSite与登录登出轮换，能在大多数Web业务中取得安全性与可用性的最佳平衡。

**问：Token校验通过后为什么仍然必须检查数据归属与参数类型？**

答：CSRF Token只用来证明请求确实出自当前已登录用户的同源表单页面，不能证明提交的目标ID归属本人，也不保证内容不含恶意SQL或脚本语义。服务端必须并行落实水平越权校验、参数白名单验证与预处理查询。

**问：将CSRF Token放在URL查询参数里会引发哪些真实泄露途径？**

答：URL中的Token会被完整写入Web服务器与反向代理访问日志、浏览器地址历史记录、同步书签以及页面跳往外部站点时的Referer请求头。防伪造凭据一旦外泄，其阻断跨站请求的前提便不复存在，因此必须放入POST体或自定义头。

## 七、总结

- 可靠Token必须兼具CSPRNG高熵随机性、会话绑定、POST传输与`hash_equals`比对。
- GET URL传令牌会导致凭据在日志、历史记录与Referer头中外泄，违背最小暴露原则。
- 令牌失败分支应明确返回403并落盘审计日志，避免静默吞错阻碍监控排查。
- 兼顾多标签页可用性与安全性，高风险操作可在会话Token外叠加二次确认。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPCSRF防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
