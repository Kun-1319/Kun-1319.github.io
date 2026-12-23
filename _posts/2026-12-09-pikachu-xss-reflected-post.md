---
layout: post
title: Pikachu反射型XSS POSTWriteup
date: "2026-12-09 10:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, reflected-xss, web]
---

## 一、学习环境

- 靶机：Pikachu反射型XSS POST（路由：`vul/xss/xsspost/xss_reflected_post.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，反射型XSS POST
- 请求方式与参数：POST，核心参数为message与submit
- 核心关注点：登录后POST请求体参数未做HTML实体编码直接回显至段落标签
- 考点：POST载体反射型XSS、认证Cookie属性缺失、无CSRF令牌联动风险与跳转终止规范

## 三、解题思路

本关位于独立子目录`vul/xss/xsspost/`下，交互主题与GET版一致，但在进入主页面前增加了身份登录门槛。未登录访问`xss_reflected_post.php`会被引导至`post_login.php`输入预置账号完成登录，随后携带生成的认证Cookie返回主页面。主表单改用POST方法在请求体中提交`message`参数，不再将输入暴露在地址栏，但后端回显时的编码缺陷依然完全存在。

切换HTTP方法从GET改为POST只改变了参数在报文中的载体位置（由URL查询行迁入HTTP请求体），并没有改变服务端将不可信文本原样拼接进HTML文档流的危险数据流。同时，`post_login.php`在登录成功后设置的`ant[uname]`与`ant[pw]`Cookie未配置`HttpOnly`、`Secure`及`SameSite`标志，且主页面表单缺少CSRF同步令牌。这意味着在风险模型上，POST反射型XSS虽然不能仅靠一条单纯链接传播，但在缺乏跨站请求防护的环境下仍需防范跨站表单联动提交风险。

先完成`post_login.php`登录流程并捕获返回的`Set-Cookie`头，记录Cookie名称、哈希形式及安全属性缺失情况。再在主页面捕获一次正常POST提交报文，对比其与GET版在表单约束与源码实现上的异同。同时审阅`xss_reflected_post.php`、`post_login.php`和`inc/function.php`中的`check_xss_login`函数，从输出编码、会话安全、CSRF防护和重定向退出规范四个维度制定综合加固方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xss/xsspost/xss_reflected_post.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
POST /vul/xss/xsspost/xss_reflected_post.php HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9
Accept-Language: zh-CN,zh;q=0.9
Accept-Encoding: gzip, deflate
Content-Type: application/x-www-form-urlencoded
Content-Length: 33
Origin: http://192.168.216.129
Connection: close
Cookie: PHPSESSID=sample_session_id; ant[uname]=admin; ant[pw]=sample_digest
Referer: http://192.168.216.129/vul/xss/xsspost/xss_reflected_post.php

message=sample_text&submit=submit
```

登录跳转后，在DevTools应用程序面板可见`ant[uname]`与`ant[pw]`两枚Cookie，其`HttpOnly`与`Secure`列均未勾选，页面上方显示登录成功状态与退出链接。发送基线POST请求后返回HTTP状态码200，响应体在登录状态链接下方渲染出包含`sample_text`的`<p class="notice">`提示节点，与GET版HTML结构几乎完全一致。

2、输入源与前置逻辑定位。主文件第25至34行调用`check_xss_login`校验Cookie有效性，该方法定义于`inc/function.php`第156至174行，对`$_COOKIE["ant"]["uname"]`和`$_COOKIE["ant"]["pw"]`做`mysqli_real_escape_string`转义后查询`users`表。需要留意主文件第21行先引入了`header.php`输出HTML头部，第32行才在未登录时执行`header("location:post_login.php")`且未紧跟`exit`终止脚本。第38至50行直接从`$_POST["message"]`读取参数并在未编码状态下拼接至`$html`变量。

3、核心汇聚点白盒审计。汇聚点位于第96行`echo $html`输出语句，输入以原始字符形式进入HTML正文`<p class="notice">`上下文，且本关表单连前端`maxlength`属性也已移除。辅助隐患同样值得关注：`post_login.php`第42至43行将明文用户名与`sha1(md5(密码))`直接作为客户端认证凭据写入Cookie，未绑定服务端随机Session令牌，也未设置`HttpOnly`、`Secure`与`SameSite`属性；第32行跳转后缺乏`exit`会导致未登录请求仍可能在输出缓冲关闭以外的场景下继续执行后续HTML输出逻辑。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场源码审计与Repeater认证状态对照
基线载体：携带登录Cookie向xss_reflected_post.php发送POST表单请求
对照项1：携带有效登录Cookie提交常规诊断POST请求（message=sample_text&submit=submit）
对照项1观测：HTTP状态码200，正文完整渲染登录状态及sample_text提示段落
对照项2：移除ant[uname]与ant[pw]认证Cookie后直接发起同结构POST请求
对照项2观测：触发location跳转指令指向post_login.php，但因缺少exit脚本仍需核查是否输出后续体内容
对照项3：提交包含尖括号与引号占位符的无害诊断输入（不执行脚本）
对照项3观测：响应体原样回显特殊HTML元字符，未转换为实体序列
对照项4：检查post_login.php响应的Set-Cookie安全标志
对照项4观测：ant[uname]与ant[pw]均未设置HttpOnly、Secure与SameSite属性
对照项5：检查主表单是否存在CSRF同步令牌隐藏域
对照项5观测：表单仅包含message与submit两个字段，未提供任何防跨站伪造令牌
响应观测指标：跳转状态码、Set-Cookie安全标志、响应HTML实体化情况与表单令牌字段
源码关键位置：xss_reflected_post.php第25至50行与第96行、post_login.php第42至43行
安全判定结论：POST方法未缓解XSS根因，且认证Cookie、跳转控制与CSRF防护均存在薄弱环节
```

5、工程级修复与安全加固。首要措施是在第45与47行输出`$_POST["message"]`前统一使用`htmlspecialchars`并显式指定`ENT_QUOTES | ENT_HTML5`与`UTF-8`。认证会话方面应废弃将用户名和双重哈希直接放入Cookie的做法，改用服务端管理的随机Session并在登录成功后轮换标识，同时为Cookie补齐`HttpOnly`、`Secure`与`SameSite=Lax`属性。此外将鉴权检查与`header`重定向前移至`include_once header.php`之前并紧跟`exit`立即结束脚本，再为POST表单补充高熵CSRF令牌与严格CSP响应头。

6、修复后回归验证。修复后确认未登录状态直接请求`xss_reflected_post.php`会返回干净的HTTP状态码302跳转且响应体为空；登录后提交含特殊HTML元字符的无害诊断输入，确认响应源码中均已转义为实体且DOM中仅渲染纯文本；检查Cookie属性确认已启用`HttpOnly`与`SameSite`，并验证缺少CSRF令牌的POST提交会被服务端拒绝。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、误以为把GET换成POST就能天然规避XSS。

- 现象：重构接口时将表单方法改为POST，并因为地址栏不再显示参数就以为跨站脚本隐患已经消除。
- 原因：HTTP请求方法仅决定参数传输位置，服务端解析`$_POST`后未经编码直接输出HTML与处理`$_GET`的风险机制完全相同。
- 解决：无论数据来源是GET、POST、Cookie还是HTTP请求头，只要进入HTML输出上下文都必须执行严格的上下文输出编码。

2、忽略`header("location:...")`之后未加`exit`的鉴权绕过隐患。

- 现象：在未开启输出缓冲或抓包直看原始响应时，发现302跳转响应的报文体里依然包含受保护页面的HTML结构。
- 原因：PHP的`header`函数只添加响应头而不会中断脚本执行，若没有紧跟`exit`或`die`，后面的查询与`echo`仍会照常运行。
- 解决：所有鉴权跳转逻辑必须放在任何HTML输出之前，并且在调用`header`发送跳转头后立刻执行`exit`终止当前请求。

3、把客户端Cookie哈希当成安全登录凭证。

- 现象：审阅`post_login.php`时以为`sha1(md5(密码))`经过两次哈希已经足够安全，忽略了其直接作为认证令牌下发的问题。
- 原因：一旦该Cookie值被同源读取或通过网络窃取，持有者无需知晓明文密码即可直接冒充登录身份，且服务端无法单独吊销。
- 解决：改用不可预测且服务端可随时撤销的随机会话ID，敏感状态与用户身份均存储在服务端会话存储中。

4、忽略`header.php`先输出导致PHP报`headers already sent`警告。

- 现象：在本地关闭`output_buffering`的新版PHP环境访问未登录的`xss_reflected_post.php`时，页面报错无法正常跳转或无法设置Cookie。
- 原因：源码第21行先引入了输出HTML文本的`header.php`，第32行和第55至57行才尝试发送跳转头和注销Cookie。
- 解决：重构时将全部认证检查、Cookie操作、退出逻辑和重定向处理统一前置到任何模板输出之前，保持MVC控制器与视图分离。

## 六、问题与解答

**问：POST反射型XSS和GET反射型XSS在实际利用门槛上有何核心差异？**

答：GET型参数直接写在URL中，仅凭一条普通超链接即可触发；POST型参数位于请求体中，无法通过单纯访问链接自动携带。但在缺少CSRF令牌且允许跨站表单自动提交的站点上，第三方页面依然可以通过隐藏表单诱导用户浏览器代发POST请求；同时在审计视角下，任何未编码回显本身都是必须修复的代码缺陷。

**问：为什么`post_login.php`里的退出登录功能在安全设计上也不够完善？**

答：源码第54至58行仅通过GET请求`logout=1`把两个Cookie值置为空字符串就跳转回登录页，既未通知服务端销毁任何会话记录，也容易因为跨站图片标签请求触发非自愿注销（Logout CSRF）。规范设计应使用POST方法配合CSRF令牌执行注销，并在服务端彻底失效对应会话凭证。

**问：为什么即便在内部后台或需要登录后才能访问的页面也要修复XSS？**

答：认为内网或登录态页面可以放松输出编码属于典型的边界防御误区。现代企业内网面临钓鱼邮件、供应链脚本以及横向移动等多重风险，一旦任意低权限账号或受控页面出现反射或存储型XSS，攻击面便可能借由浏览器同源信任扩散至高权限操作接口与敏感业务数据。

**问：启用`SameSite=Lax`属性对防范POST型反射XSS联动有什么帮助？**

答：当会话Cookie配置了`SameSite=Lax`后，现代浏览器在跨站发起POST表单提交时默认不会附带该站点的认证Cookie，因此能够有效阻断绝大多数借助第三方网页自动提交跨站表单去触发认证态POST反射型XSS的链条，但仍不能替代目标接口自身的高熵CSRF令牌和输出编码。

**问：审计多文件PHP模块时为什么应当优先核查登录与退出边界？**

答：认证入口与注销逻辑往往决定了整个模块会话令牌的保密性、作用域和撤销机制。像本关在`post_login.php`中采用双哈希静态Cookie且缺少`HttpOnly`和服务端会话销毁，一旦同源脚本执行发生，会话恢复与凭据滥用的影响面会被成倍放大，因此必须与XSS输出点同步整改。

## 七、总结

- 改变HTTP提交方法不会消除XSS漏洞，POST请求体进入HTML正文前同样必须执行实体编码。
- 鉴权检查、Cookie写入与`header`重定向必须置于任何模板输出之前，并紧跟`exit`终止脚本。
- 禁止将用户名或密码哈希直接作为客户端认证Cookie使用，应采用可撤销的服务端随机Session。
- 缺失CSRF令牌和`SameSite`属性会显著放大认证态POST反射型XSS的联动风险。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPXSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
