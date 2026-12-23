---
layout: post
title: SQLi-Labs第36关mysql_real_escape_string宽字节绕过审计Writeup
date: "2026-12-14 14:00:00 +0800"
categories: [CTF, SQLi-Labs, Web]
tags: [sqli-labs, sqli, gbk, multibyte, escape-string, hex, get, web]
---

## 一、学习环境

- 靶机：SQLi-Labs第36关mysql_real_escape_string宽字节绕过审计（目录：`Less-36/index.php`）
- 地址：本地phpStudy环境SQLi-Labs靶场（`D:\phpstudy_pro\WWW\sqli-labs\Less-36`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy与Repeater、浏览器DevTools网络面板、本地PHP源码编辑器

## 二、题目信息

- 平台：SQLi-Labs
- 题型：Web，SQL注入第36关
- 请求方式与参数：GET（URL查询字符串传参），核心参数为查询参数id
- 核心关注点：mysql_real_escape_string在SET NAMES gbk之前调用且未用mysql_set_charset同步连接编码
- 考点：mysql_real_escape_string调用时序缺陷、客户端与服务端编码脱节、strToHex观测与预处理迁移

## 三、解题思路

第36关把上一阶段常见的addslashes替换成了当时在PHP社区中更受推崇的mysql_real_escape_string函数，并且特意在页面底部增加了一个自定义的strToHex函数，用于把转义后的查询字符串以十六进制字节序列直观打印出来。很多开发者误认为只要把addslashes升级为mysql_real_escape_string就可以高枕无忧地防御宽字节注入，然而本关真实源码揭示了一个非常隐蔽且高频的误用模式：转义函数依赖libmysqlclient客户端库已知的连接字符集，一旦调用顺序和编码设置API用错，它依然会退化为不感知GBK的单字节转义。

深入理解本关的关键在于区分客户端库状态与服务端会话状态。第一，在Less-36/index.php中，check_quotes函数内部的mysql_real_escape_string发生在第26行，而mysql_query下发SET NAMES gbk却发生在第36行，转义动作发生时数据库连接甚至尚未切换编码。第二，即便把SET NAMES gbk语句提前到转义之前，由于它只是一条普通SQL指令，libmysqlclient客户端库并不会因此自动更新内部记录的当前字符集状态，仍然按默认单字节编码（通常是latin1）执行转义规则。只有使用专用API即mysql_set_charset或mysqli_set_charset，才能同步更新客户端与服务端双方的字符集语义。

审计使用real_escape_string类函数的老旧PHP代码时，切忌看到函数名就提前跳过检查。第一步应沿Less-36/index.php追踪数据库连接初始化文件sql-connect.php，确认是否调用过mysql_set_charset；第二步核对check_quotes与SET NAMES gbk之间的精确行号顺序；第三步观察底部strToHex辅助函数的实现细节，核实字节十六进制转换逻辑以及无HTML编码回显带来的次生问题；第四步对照不同字符集设定方式对客户端转义行为的影响，最终收敛到预处理参数绑定这一根治路径。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Less-36/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
GET /sqli-labs/Less-36/index.php?id=1 HTTP/1.1
Host: 192.168.216.129
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Accept-Language: zh-CN,zh;q=0.9
Connection: close
```

请求基线参数id=1时，页面正常返回HTTP状态码200与用户账号口令区域，底部Hint显示转义结果1以及对应的十六进制输出31（字符1的ASCII码）。当参数id中夹带普通特殊字符时，Hex栏目会把转义后插入的0x5C字节直接映射为十六进制数值5c，非常便于在教学和白盒调试阶段验证客户端库到底插入了哪些字节。未传id时同样只提示输入数值ID，但底部Hint与strToHex仍尝试处理未初始化变量。

2、输入源与前置逻辑定位。在Less-36/index.php第15行引入sql-connect.php建立数据库连接，核查该公共文件可见其全程未调用mysql_set_charset设定字符集。第17行到第21行定义了check_quotes函数，内部仅调用无显式连接句柄参数的mysql_real_escape_string函数。第26行在收到GET参数id后立即调用check_quotes完成转义，并将结果写入result.txt日志文件。直到第36行程序才下发mysql_query执行SET NAMES gbk，导致转义阶段与解析阶段处于完全不同的编码状态和先后时序中。

3、核心汇聚点白盒审计。本关SQL汇聚点位于第37行到第39行，拼装语句为单引号包裹的字符串查询SELECT * FROM users WHERE id=引号内拼接id并限制LIMIT 0到1，错误分支在第52行调用print_r直接打印mysql_error原始信息。第70行到第80行还额外定义了strToHex函数，逐字节调用dechex与ord拼接十六进制结果后回显。代码审计发现该函数存在两处细节瑕疵：一是未用str_pad补齐两位前导零，遇到小于0x10的控制字节时会丢失位数产生歧义；二是前面的Hint直接拼接输出id原文本身，缺少htmlspecialchars转义。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
对照项1：基线数字参数（参数id传入1）
观测结果：正常返回单条用户记录，Hint显示1，strToHex输出31
审计判断：ASCII数字0x31经过转义保持原样，验证了Hex观测通道的准确映射关系

对照项2：普通单字节引号与反斜杠输入对照
观测结果：strToHex输出中清晰出现5c字节前缀，说明mysql_real_escape_string已按单字节规则插码
审计判断：执行转义时客户端连接库仍处于默认单字节字符集状态，并未按GBK规则处理

对照项3：调用顺序与SET NAMES语义分裂分析
观测结果：源码第26行执行转义，第36行才下发SET NAMES gbk，且未使用mysql_set_charset同步句柄
审计判断：即便调换两行位置，单纯使用SET NAMES语句也无法通知客户端C库更新转义表

对照项4：strToHex前导零缺失与输出编码审查
观测结果：dechex函数对小于16的字节值只返回单个十六进制字符，Hint文本无HTML实体编码
审计判断：调试函数本身存在输出精度隐患，且直接回显用户输入会额外引入XSS风险

对照项5：字符集与参数类型双重隐患对比
观测结果：id在SQL中被单引号包裹，但业务需求明确提示numeric value
审计判断：业务本应采用整数白名单校验，却误用有编码缺陷的字符串转义函数替代类型校验

对照项6：缺失参数id直接访问页面
观测结果：主体提示请输入数值ID，但底部Hint与strToHex代码位于if分支外继续引用变量id
审计判断：未初始化变量与调试输出耦合，重构时需一并移入受控渲染逻辑
```

5、工程级修复与安全加固。最彻底的工程整改方式是废除旧版mysql扩展及依赖客户端转义状态的mysql_real_escape_string机制，改用PDO或mysqli扩展并启用真正的服务端预编译查询（PDO应关闭模拟预处理ATTR_EMULATE_PREPARES）。对于本关id这类明确代表编号的查询参数，同时在入口叠加FILTER_VALIDATE_INT正整数严格校验。连接建立后务必调用mysqli_set_charset或DSN参数明确指定utf8mb4编码，绝不再通过SET NAMES语句动态切换编码。此外需删除result.txt明文落盘与底部strToHex调试回显，并对数据库错误做统一脱敏处理。

6、修复后回归验证。修复验收应围绕四项测试展开。首先确认合法id值能够稳定返回预期业务字段且不再泄漏密码原文与调试十六进制信息。其次验证传入含引号、反斜杠及多字节高字节边界序列时，服务端均按纯字面量或非法整数参数拒绝处理，不产生任何数据库语法错误。第三通过抓包确认HTTP响应体不再包含mysql_error内部细节或未经编码的用户输入。最后通过静态代码审计确认项目中已不存在mysql_real_escape_string与SET NAMES gbk的残留调用。本文基于本地SQLi-Labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、盲信mysql_real_escape_string绝对能免疫宽字节注入。

- 现象：项目从addslashes迁移到mysql_real_escape_string后便移除其他防御检查，但在GBK连接下仍出现转义失效问题。
- 原因：该函数只是依据libmysqlclient记录的当前字符集执行转义，若驱动不知晓服务端真实编码为GBK，仍会按单字节规则插入0x5C。
- 解决：必须使用mysql_set_charset或mysqli_set_charset同步客户端与服务端编码，并优先整体迁移到参数化预处理查询。

2、误把SET NAMES SQL指令等同于驱动级字符集API。

- 现象：开发者将mysql_query下发SET NAMES gbk挪到转义函数之前，却发现客户端转义行为没有任何变化。
- 原因：SET NAMES只修改MySQL服务端会话变量，不会同步更新PHP本地驱动库内部的字符集映射表。
- 解决：始终在连接创建后立即通过驱动原生API（例如mysqli_set_charset或PDO DSN charset）指定utf8mb4。

3、忽视PDO模拟预处理可能重新引入编码隐患。

- 现象：即便代码改写了PDO的prepare与execute调用，但在旧版配置与错误字符集下仍被质疑存在宽字节风险。
- 原因：PDO对MySQL默认开启ATTR_EMULATE_PREPARES时会在客户端本地模拟拼装转义SQL，依然受连接字符集配置准确性影响。
- 解决：在PDO连接选项中显式设置ATTR_EMULATE_PREPARES为false以强制服务端真实预处理，并统一DSN字符集为utf8mb4。

4、在strToHex等自研调试工具中忽略边界格式化。

- 现象：排查含换行符或空字节的输入时，十六进制字符串长度出现奇数位，导致人工解码错位。
- 原因：PHP函数dechex不会为小于0x10的数值补齐前导0，如0x0a会被输出为单个字符a。
- 解决：调试阶段使用PHP内置bin2hex函数替代手写dechex循环，并在生产部署前彻底移除此类诊断回显代码块。

## 六、问题与解答

**问：real_escape_string与addslashes防宽字节有何本质差异？**

答：addslashes是完全独立的PHP语言级字符串函数，它没有任何数据库连接上下文概念，永远只能机械地按单字节处理特殊符号。而mysql_real_escape_string会向当前MySQL驱动连接句柄查询已记录的字符集信息，在客户端明确知道连接为GBK的前提下才具备多字节感知转义能力。但在Less-36中，该函数既在SET NAMES gbk之前调用，又缺乏mysql_set_charset同步驱动状态，因此它的行为在事实上退化成了与addslashes相同的单字节转义。

**问：为什么仅把SET NAMES gbk语句移到check_quotes前面仍不能彻底修复问题？**

答：因为mysql_query执行的SET NAMES gbk仅仅是一条发送给MySQL服务端的普通SQL文本命令，它只会更新数据库服务端当前会话对接收语句的解析字符集，却不会反向通知PHP进程中的libmysqlclient客户端库同步更新内部编码状态。客户端库仍然认为当前连接是默认的单字节latin1字符集，继续按单字节规则在特殊字符前插入0x5C反斜杠，最终服务端与客户端的编码认知依旧处于分裂状态。

**问：本关页面底部新增的strToHex函数在安全审计中起到了什么辅助作用？**

答：strToHex函数能够把经过check_quotes处理后的最终变量字节逐一转换为十六进制形式输出在页面上，这在白盒学习与协议排障时非常直观。它让我们无需猜测服务端实际接收并转义后的隐藏不可见字符，就能直接观察0x5C反斜杠是否被插入、原始高字节编码是否保持完整。不过在真实生产系统中，这类打印内部转换字节的调试函数会大幅降低攻击者的探测成本，应当在上线前完全移除。

**问：从代码演进角度看迁移到PDO预处理时有哪些关键配置不能遗漏？**

答：在PHP中使用PDO连接MySQL时，除了将所有动态值替换为占位符参数外，还必须关注两个核心配置项：第一是在DSN连接字符串中明确声明charset=utf8mb4，确保握手阶段就统一双方编码语义；第二是将PDO模拟预处理选项ATTR_EMULATE_PREPARES显式设为false，关闭客户端本地模拟拼装转义模式，强制使用MySQL协议层的原生预编译执行。这样既消除了字符集分裂风险，也阻断了手工拼接漏洞的复发。

**问：除了编码问题外Less-36在参数设计与错误处理上还暴露了哪些老旧习惯？**

答：首先本关使用废弃多年的mysql扩展，在高版本PHP中已直接移除无法运行；其次查询意图明明是按数字编号id检索用户，代码却未做整数校验而将其强行放进单引号字符串中配合转义处理；第三在查询失败时直接调用print_r打印mysql_error原始错误，并把用户输入直接写入Web目录result.txt且不编码回显到底部Hint。这些细节在真实系统评估中都需要一并列为整改项。

## 七、总结

- mysql_real_escape_string只有在驱动明确知晓连接字符集时才具备多字节感知能力。
- SET NAMES仅影响服务端会话，同步客户端与服务端字符集必须依赖专用API或DSN配置。
- 迁移PDO预处理时需显式指定utf8mb4并关闭模拟预处理ATTR_EMULATE_PREPARES。
- 手写dechex调试函数存在前导零丢失瑕疵，生产环境应清理全部诊断输出与明文日志。

参考资料：[SQLi-Labs官方项目](https://github.com/Audi-1/sqli-labs)、[OWASPSQL注入防护指南](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)
