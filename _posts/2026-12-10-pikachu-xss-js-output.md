---
layout: post
title: PikachuXSS JavaScript输出Writeup
date: "2026-12-10 11:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, javascript, web]
---

## 一、学习环境

- 靶机：PikachuXSS JavaScript输出（路由：`vul/xss/xss_04.php`）
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129
- 常用工具：Burp Suite、浏览器DevTools与本地源码审阅工具

## 二、题目信息

- 平台：Pikachu
- 题型：Web，XSS JavaScript输出
- 请求方式与参数：GET，核心参数为message与submit
- 核心关注点：将GET参数原样嵌入script标签内以单引号定界的JS字符串变量赋值语句
- 考点：JavaScript上下文编码、HTML与JS双解析层、json_encode安全标志与data属性解耦

## 三、解题思路

本关是Pikachu整个XSS系列的收官之作，重点演示当用户输入被动态嵌入`<script>`脚本代码块内部时，防御策略为何与普通HTML正文及属性场景截然不同。页面继续询问喜欢的NBA球员（提示输入`tmac`可看到图片彩蛋），并在HTML底部的内联脚本中直接把服务端PHP变量`$jsvar`拼进JavaScript变量`$ms`的初始化语句中，随后再由jQuery读取`$ms`并更新页面提示。

当浏览器解析`<script>`元素内部的内容时，会先由HTML解析器以原始文本状态寻找`</script>`结束标记，再将中间内容整体交给JavaScript引擎做词法与语法分析；关键在于JavaScript引擎**不会**对字符串字面量里的HTML实体（如`&#039;`）做自动解码。若像第34行注释那样简单套用`htmlspecialchars`，虽然能阻断HTML标签闭合，却会把正常英文名里的标点永久变成乱码实体字符串破坏功能。反之，若仅做简单反斜杠转义而忽略闭合脚本标签序列，浏览器外层的HTML解析器仍会提前终止`<script>`块导致边界逃逸。因此JS上下文必须同时防备JS字符串定界符逃逸与HTML`</script>`标签提前闭合双重边界。

先输入`tmac`与普通英文名分别观察页面底部`<script>`块里的真实生成代码以及jQuery`text`更新结果。随后对照`vul/xss/xss_04.php`第32至38行和第80至93行，明确区分安全的`#fromjs`文本赋值与高危的PHP到JS变量插值。再通过诊断对照理解HTML实体在JS引擎内不还原的现象，最终采用`json_encode`安全标志位或`data-*`属性解耦方案实现无副作用修复。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`vul/xss/xss_04.php`。以下为依据关卡表单结构整理的典型基线HTTP报文示例。

```http
GET /vul/xss/xss_04.php?message=sample_player&submit=submit HTTP/1.1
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
Referer: http://192.168.216.129/vul/xss/xss_04.php
```

发送基线请求后返回HTTP状态码200，查看响应源码底部可见`<script>`块内生成了`$ms=...sample_player...;`赋值语句（源码中以单引号包裹），随后页面上的`<p id="fromjs">`被脚本写入`无论如何不要放弃心中所爱..`。若输入参数值为`tmac`，则额外输出对应球员图片并显示`tmac确实厉害`文案。

2、输入源与前置逻辑定位。源码第32至38行检测`isset($_GET["submit"])`且`$_GET["message"]`不等于null后，直接把原始参数赋给`$jsvar`变量，第34行保留了一行被注释的`htmlspecialchars`对比示例。随后第81行直接在HTML模板底部的`<script>`块内执行PHP输出插值写入`$ms`变量，第82至90行的前端jQuery逻辑则使用安全的`.text()`方法更新`#fromjs`节点内容。

3、核心汇聚点白盒审计。真正的高危汇聚点位于第81行的服务端到JavaScript字符串插值，而不是第84和87行的jQuery`.text()`调用。由于`$jsvar`既未经过JavaScript字面量转义，也未防范反斜杠、换行符以及`</script>`闭合序列，任何包含字符串定界符、行终止符或HTML脚本结束标签的数据都能突破JS赋值语句乃至整个`<script>`元素。此外该行直接把未声明作用域的变量`$ms`赋值到全局环境，也违背严格模式前端编码规范。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照环境：本地隔离Pikachu靶场源码审计与JS词法解析对照
基线载体：GET请求传递message并在页面底部script块内赋值给$ms变量
对照项1：输入常规诊断名（message=sample_player&submit=submit）
对照项1观测：HTTP状态码200，script块内变量被赋值为sample_player，#fromjs安全更新文本
对照项2：输入合法彩蛋名（message=tmac&submit=submit）
对照项2观测：条件分支同时满足服务端图片输出与前端tmac提示文案展示
对照项3：输入包含单引号、反斜杠或斜杠的无害诊断文本（观察语法错误）
对照项3观测：DevTools控制台抛出Uncaught SyntaxError，证明输入直接参与了JS语法解析
对照项4：对照注释中若开启htmlspecialchars的效果
对照项4观测：JS不会把实体符号还原为原始标点，导致含特殊符号的合法值与业务比较失配
对照项5：检查#fromjs元素更新方法
对照项5观测：jQuery采用text方法写入纯文本，本身安全但无法弥补第81行插值缺口
响应观测指标：内联script块源码、Console语法错误、#fromjs纯文本结果与双解析层行为
源码关键位置：vul/xss/xss_04.php第32至38行与第80至93行内联script块
安全判定结论：内联脚本直接插值突破JS字符串与HTML标签双重边界，需采用安全JSON编码或data属性解耦
```

5、工程级修复与安全加固。推荐的首选解耦方案是彻底停止把服务端动态数据直接拼进`<script>`代码块：改将数据写入HTML元素自定义属性（如`<div id="player-data" data-message="..."></div>`，值经`htmlspecialchars`加`ENT_QUOTES`与`UTF-8`编码），外部JS模块再通过`element.dataset.message`安全读取纯字符串。若确需在内联脚本中初始化数据，必须去掉外层手写引号并使用`json_encode`配合安全标志`JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT`（避免`</script>`闭合、引号与和号风险），同时搭配`Content-Security-Policy`禁用未授权内联脚本。

6、修复后回归验证。修复后在测试环境分别提交`tmac`、含单双引号、反斜杠、换行符以及`</script>`占位文本的诊断输入，确认DevTools控制台零`SyntaxError`报错、原始HTML未出现提前闭合的脚本标签、DOM与JS内存中读取到的字符串内容与用户输入完全一致且无任何未授权脚本执行，同时彩蛋功能正常。本文基于Pikachu官方开源源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、照搬HTML编码函数`htmlspecialchars`直接套入JS字符串。

- 现象：虽然拦截了尖括号和引号逃逸，但当业务需要传入带有正常标点的名称或文本时，前端显示与字符串比较全部出错。
- 原因：JS引擎在执行期不会把HTML实体（如`&quot;`或`&#039;`）还原为原本的符号字符，破坏了数据保真度。
- 解决：采用与上下文匹配的编码方案：JS内联数据用带`JSON_HEX_TAG`等标志的`json_encode`，或者通过HTML`data-*`属性中转。

2、仅用`addslashes`或替换引号却遗漏`</script>`标签闭合。

- 现象：手工在引号和反斜杠前加转义符后以为JS字符串已经安全闭合，却忘记外层HTML解析器的优先级更高。
- 原因：HTML解析器在把内容交给JS引擎之前扫描到`</script>`字面序列就会立即结束脚本块，根本不管它是否位于JS引号内部。
- 解决：内联JSON输出必须启用`JSON_HEX_TAG`将尖括号转为Unicode转义（如`\u003C`和`\u003E`），彻底杜绝外层标签提前闭合。

3、误把jQuery的`.text()`安全渲染点当作漏洞所在。

- 现象：审阅源码时看到`$("#fromjs").text(...)`和动态插入文本就把精力耗在前端DOM方法上，忽略了第81行真正的PHP插值。
- 原因：jQuery`.text()`底层使用`textContent`机制渲染纯文本，是本关中少数相对安全的片段；漏洞实际出在更早的服务端脚本生成阶段。
- 解决：按照数据进入时间顺序追踪第一个失守的语法边界，先修复PHP到JS的插值，再保持前端继续使用`.text()`而非`.html()`。

4、使用`json_encode`时忘记移除模板里原有的外层引号。

- 现象：把`echo $jsvar`改成`echo json_encode($jsvar)`后未去掉外侧引号，结果页面立刻报JS语法错误。
- 原因：`json_encode`输出的字符串本身已经自带合法的双引号定界符，再在外面套一对引号会变成相邻字符串字面量错误。
- 解决：使用`json_encode`直接输出完整JS值表达式并赋值给`const ms`，不要在外层手工包裹任何引号。

## 六、问题与解答

**问：为什么说HTML实体编码和JavaScript字符串转义不能互相替代？**

答：HTML实体编码（例如把引号转为实体）是给HTML解析器看的语法转义，而JavaScript引擎根本不识别HTML实体规则，会把它们当成普通字符字面量保留，既破坏功能又可能在特定反斜杠组合下失效。相反，纯JS反斜杠转义无法阻止外层HTML解析器识别到闭合标签序列而提前截断脚本。因此必须使用面向对应双层解析器的编码方案。

**问：为什么`data-*`属性方案在现代工程中比内联`json_encode`更受推荐？**

答：采用`data-*`属性（或独立JSON配置接口）把服务端数据彻底移出`<script>`标签后，前端业务逻辑可以100%存放在静态外部JS文件中，既避免动态生成脚本带来的语法逃逸风险，又能顺利落地不开启`unsafe-inline`的严格CSP策略。这在安全性、可缓存性与前后端解耦度上都优于内联脚本插值。

**问：调用PHP`json_encode`向内联脚本输出数据时应该搭配哪些关键安全标志？**

答：必须同时传入`JSON_HEX_TAG`（转义尖括号防止闭合`</script>`）、`JSON_HEX_AMP`（转义与号）、`JSON_HEX_APOS`（转义单引号）和`JSON_HEX_QUOT`（转义双引号）。这套标志能把最危险的HTML与JS定界符全部转换为安全的Unicode转义序列，同时保证JS运行时无损还原为原始字符串内容。

**问：如果把jQuery里的`.text()`错误替换为`.html()`会引发什么二次问题？**

答：即使第81行已经用`json_encode`安全还原了`$ms`里的原始字符，只要前端后续把包含尖括号的合法字符串传给`.html()`或`innerHTML`，仍会再次触发DOM型XSS。因此服务端安全传递数据与前端安全渲染文本必须两端同时达标，缺一不可。

**问：复盘全部十道XSS关卡后该如何总结一套通用的编码选型原则？**

答：核心原则是数据在哪个解析上下文渲染就按哪个上下文编码：HTML正文用`ENT_QUOTES`实体编码；HTML属性双引号包裹并做`ENT_QUOTES`编码；`href`等URL属性先校验`http`/`https`协议白名单再做属性编码；JS内联数据用带十六进制转义标志的`json_encode`或迁入`data-*`属性；DOM操作优先使用`textContent`与安全API。

## 七、总结

- HTML与JavaScript解析器串联工作，JS引擎不会还原HTML实体，外层HTML会抢先截断`</script>`。
- 首选通过`data-*`属性或独立API向外部JS传递数据，避免在内联`<script>`块中直接插值。
- 若必须使用内联初始化，应移除外层手工引号并搭配`json_encode`的`JSON_HEX_*`安全标志。
- XSS防护不存在万能单一函数，必须严格按照输出汇聚点的真实上下文精准选型并叠加CSP。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPXSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
