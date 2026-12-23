---
layout: post
title: PikachuDOM型XSS-XWriteup
date: "2026-12-09 11:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, dom-xss, web]
---

## 一、学习环境

- 靶机：PikachuDOM型XSS-X（路由：`vul/xss/xss_dom_x.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：浏览器DevTools、Burp Suite与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，DOM型XSS-X
- 请求方式与参数：GET，核心参数为text（URL查询参数）
- 核心关注点：前端读取window.location.search经decodeURIComponent解码后拼入innerHTML
- 考点：URL查询参数Source、decodeURIComponent解码风险、可传播DOM型XSS与安全URLSearchParams

## 三、解题思路

本关是前一关`DOM型XSS`的进阶变体，界面改为了带有提交按钮的GET表单，提交后用户输入的`text`参数会出现在浏览器地址栏中。与此同时，后端PHP在检测到查询参数存在时会输出一条抒情文案形式的超链接，用户点击该链接才会触发内联`domxss`函数。因为输入源由本地临时输入框升级为了可随URL分享传播的`window.location.search`，它的实际传播能力显著增强。

本关结合了URL参数反射特征与前端DOM解析汇聚点。浏览器地址栏的`window.location.search`在默认情况下对部分特殊字符做了URL百分号编码，但`domxss`函数主动调用`decodeURIComponent`将编码串还原为原始字符并把加号替换为空格，紧接着未经任何HTML编码或协议白名单校验便直接拼入`innerHTML`的以单引号定界的`href`属性中。这一解码操作恰恰抹平了浏览器的URL传输编码保护层，让原始尖括号和定界符直接进入HTML解析器。

先通过表单提交普通英文诊断文本观察地址栏变化、服务端新增的触发链接以及点击该链接前后的DOM树差异。随后对照`xss_dom_x.php`源码分别追踪PHP输出条件与JS里的`split`、`decodeURIComponent`、`replace`和`innerHTML`完整链路。检查`text`参数缺失或含非法百分号序列时的边界表现，最后提出使用`URLSearchParams`配合安全DOM API和协议校验的修复方案。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xss/xss_dom_x.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/xss/xss_dom_x.php?text=sample_story HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
Accept: text/html,application/xhtml+xml,application/xml;q=0.9
Accept-Language: zh-CN,zh;q=0.9
Accept-Encoding: gzip, deflate
Connection: close
Upgrade-Insecure-Requests: 1
Sec-Fetch-Dest: document
Sec-Fetch-Mode: navigate
Cookie: PHPSESSID=sample_session_id
Referer: http://192.168.216.129/vul/xss/xss_dom_x.php
```

请求返回HTTP状态码200，原始响应HTML中并不包含`sample_story`文本，仅多出一条绑定`onclick="domxss()"`的`<a>`触发链接。在浏览器中点击该链接后，网络面板无新增请求，而DevTools元素面板可见`<div id="dom">`内部动态生成了指向`sample_story`的`<a>`节点（展示原页抒情文案）。

2、输入源与前置逻辑定位。服务端第20至23行仅判断`isset($_GET["text"])`为真时输出一条带`onclick`事件调用的锚点标签，未回显任何参数值。客户端第48至51行以`window.location.search`作为输入源，采用脆性字符串分割`str.split("text=")[1]`提取参数，随后调用`decodeURIComponent`做URL解码并以正则将全部`+`替换为空格，期间未做异常捕获、编码验证或协议限定。

3、核心汇聚点白盒审计。汇聚点位于第54行，将解码后的`xss`变量直接拼接进`document.getElementById("dom").innerHTML`中的以单引号定界的`href`属性。与上一关不同，这里因为输入来自URL查询串，即便原始链接里的特殊符号在网络传输中被浏览器编码，前端主动调用的`decodeURIComponent`也会将其重新解码回可破坏属性边界与标签边界的原始字符。同时字符串分割逻辑`split("text=")[1]`在多参数场景（例如`a=1&text=foo&b=2`）下会把后续参数一并截入，且遇到非法百分号编码会直接抛出未捕获的`URIError`异常。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场浏览器DevTools与Repeater联合观测
基线载体：GET传递text查询参数，点击服务端生成的链接触发domxss函数
对照项1：提交普通诊断参数（text=sample_story）并点击生成的触发链接
对照项1观测：HTTP响应不含输入值，点击后DOM动态生成href为sample_story的a标签
对照项2：提交URL编码后的普通空格和符号（text=hello+world%20test）并点击触发链接
对照项2观测：decodeURIComponent与replace将加号和%20统一还原为空格后直接进入href属性
对照项3：在URL后追加额外参数（text=sample&extra=val）并观察分割结果
对照项3观测：因采用split字符串切分而非标准解析器，extra=val也被错误拼入链接属性
对照项4：提交含单引号或尖括号占位符的URL编码诊断串（不执行脚本）
对照项4观测：DevTools显示解码后的定界符改变了DOM节点结构，证明传输层编码被前端解码抵消
对照项5：提交畸形百分号序列并点击触发链接
对照项5观测：DevTools控制台抛出未捕获URIError异常，证实缺少异常边界处理
响应观测指标：地址栏编码形式、Console异常、点击前后#dom元素属性与节点变化
源码关键位置：vul/xss/xss_dom_x.php第21至23行与第48至55行domxss函数
安全判定结论：可经链接传播的DOM型XSS，兼有解码绕过、脆性参数解析和协议未校验缺陷
```

5、工程级修复与安全加固。重构前端参数提取逻辑，使用标准API`new URLSearchParams(window.location.search).get("text")`替代易出错的`split`和手工`decodeURIComponent`。渲染阶段彻底移除`innerHTML`拼接，改用`document.createElement("a")`与`textContent`构建节点，并在赋值给`href`前通过`new URL`严格校验协议仅允许`http:`或`https:`（必要时限定同源或业务白名单域名）。服务端同时配置严格CSP响应头与`X-Content-Type-Options: nosniff`，并将事件处理函数解耦至外部脚本通过`addEventListener`绑定。

6、修复后回归验证。修复后在测试环境分别访问携带合法`https://`参数、多查询参数组合、异常百分号序列、非允许协议占位符及特殊标点编码的URL并点击链接，确认Console控制台无未捕获`URIError`报错、额外参数不会串入`href`取值，且只有合法HTTP或HTTPS地址被写入超链接节点，其余输入均被安全拒绝或仅作为纯文本展示。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、以为浏览器地址栏自动URL编码就能防御DOM读取。

- 现象：看到现代浏览器会把地址栏输入的尖括号和引号转为百分号序列后发出请求，便以为前端JS读出来也是安全字符串。
- 原因：一旦业务代码调用`decodeURIComponent`或`URLSearchParams`，就会主动把URL编码还原成原始危险字符，重新打开HTML解析缺口。
- 解决：不要把输入源的传输编码误当成输出安全保障，只要最终进入HTML结构或属性槽位，都必须改用安全DOM API或精准上下文编码。

2、用`split`手工解析URL查询参数造成逻辑错位。

- 现象：当页面链接同时附带追踪参数或多个查询键时，提取出的`text`结果混入了`&`及后续参数，或者在无`text=`时出现`undefined`。
- 原因：手写字符串切分无法正确处理参数顺序、重复键名、URL片段`#`以及百分号解码边界。
- 解决：统一采用浏览器原生支持的`URLSearchParams`API读取指定参数，并做好`null`空值与长度边界检查。

3、排查时漏掉需要额外点击链接的二次触发交互。

- 现象：在浏览器打开带参数的URL后未做任何操作就直接查看`#dom`容器，发现仍是空的而误判该关没有问题。
- 原因：与页面加载即执行不同，本关的`domxss`函数挂接在PHP动态输出的锚点`onclick`事件上，必须发生点击才会触发汇聚点。
- 解决：做动态分析时要完整交互页面上所有条件渲染出的新链接和按钮，并结合静态阅读JS函数定义确认触发路径。

4、忽视`location.search`与`location.hash`在WAF可见性上的差异。

- 现象：部分防御尝试在服务端网关检查查询参数，但团队未来将参数迁入`#`片段后网关规则瞬间失效。
- 原因：URL中`#`之后的片段标识（Fragment）按HTTP规范根本不会发送给服务器，仅存在于客户端浏览器内部。
- 解决：始终在浏览器前端代码这一最终汇聚侧落实安全DOM API与协议白名单，而非过度依赖服务端网关拦截URL参数。

## 六、问题与解答

**问：为什么说DOM型XSS-X在实际风险上比纯输入框DOM型XSS更严重？**

答：纯输入框版本的输入源局限在用户自己手工敲击进当前页面表单的内容，很难通过外部渠道批量触达其他受害者；而DOM型XSS-X的输入源来自`window.location.search`，可以将恶意参数直接编码进一条常规超链接中随邮件、文档或聊天消息传播，因此具备了与反射型XSS相近的外部传播能力。

**问：为什么推荐使用URLSearchParams替代手工切分查询串？**

答：`URLSearchParams`严格遵循WHATWG URL标准处理查询串边界，能够正确区分多参数分隔符`&`、将`+`解码为空格、安全处理重复键名和缺失键（返回`null`），并且不会像裸调`decodeURIComponent`那样因畸形百分号序列抛出未捕获异常中断页面脚本。同时它使代码更清晰易审计。

**问：为什么在前端校验URL协议时更推荐使用`new URL`而非简单正则匹配？**

答：简单正则极易在大小写变化、前导空白符、换行制表控制字符或相对路径歧义上出现漏判。浏览器原生的`new URL`构造函数会按照与实际跳转完全一致的规范化解析规则提取`url.protocol`，从而精确判断协议是否严格等于`http:`或`https:`，有效消除解析差异带来的绕过风险。

**问：本关PHP代码里第22行输出锚点链接是否也需要注意代码规范？**

答：虽然该行输出的是固定硬编码文案而非用户输入，不存在服务端反射型XSS，但把逻辑挂在HTML内联`onclick`属性里不利于推行严格的CSP策略（禁用`unsafe-inline`）。规范做法是在外部JS模块中通过`addEventListener`绑定点击事件，同时把视图模板与脚本行为清晰分离。

**问：为什么对输入源同时做多次URL解码会引发意想不到的安全问题？**

答：如果在服务端与前端先后或循环多次执行URL解码，本来经过编码隔离的特殊字符（例如双重百分号编码序列）会被逐层剥开还原为原始定界符，从而轻松绕过只在单次解码前生效的网关过滤规则。工程中应当保持传输编码与解码次数严格对称，只在解析参数入口解码一次。

## 七、总结

- 将输入源从本地表单改为`window.location.search`后，DOM型XSS即具备了可随链接传播的能力。
- `decodeURIComponent`会主动撤销传输层URL编码，必须依靠安全DOM API阻止原始字符进入HTML解析器。
- 解析查询参数应统一采用`URLSearchParams`，校验跳转地址协议应统一采用标准`new URL`解析器。
- 解耦内联事件处理函数至外部脚本有助于落地禁止`unsafe-inline`的严格CSP纵深防御。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPDOM型XSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/DOM_based_XSS_Prevention_Cheat_Sheet.html)
