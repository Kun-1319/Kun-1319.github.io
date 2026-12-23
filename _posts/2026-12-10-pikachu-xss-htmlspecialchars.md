---
layout: post
title: PikachuXSS htmlspecialchars编码Writeup
date: "2026-12-10 10:20:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, xss, output-encoding, web]
---

## 一、学习环境

- 靶机：PikachuXSS htmlspecialchars编码
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129

## 二、题目信息

- 平台：Pikachu
- 题型：Web，XSS htmlspecialchars编码
- 考点：htmlspecialchars、HTML文本、属性上下文

## 三、解题思路

PHP页面常使用htmlspecialchars将有特殊含义的HTML字符转换成可显示的文本表示。

编码函数需要结合最终输出环境使用，HTML文本、属性和脚本环境的处理规则并不相同。

## 四、解题步骤

1、确认练习场景。根据官方关卡目录找到XSS htmlspecialchars编码，理解页面提供的功能以及需要保护的数据。

2、分析安全逻辑。确认输出位置、模板转义方式及字符集设置，检查正常文字和符号的显示效果。

3、设计修复验证。使用虚构数据检查修复后的预期行为。

```text
示例：普通输入：<课程>&教材
预期：浏览器按文字显示原有字符
```

4、完善防护。统一使用模板自动转义或适当的HTML编码，同时为非HTML文本环境采用对应策略。同时通过正常输入确认原功能仍可使用。本题依据公开资料整理，示例为修复验证的预期结果。

## 五、踩坑记录

1、忽略字符集。

- 现象：部分多字节文字显示异常。
- 原因：输入和输出使用的编码配置不统一。
- 解决：统一采用UTF-8并检查编码配置。

2、在所有环境复用同一个函数。

- 现象：HTML文本编码被用于不适合的输出位置。
- 原因：不同语言环境的语法规则不同。
- 解决：依据最终环境选择编码方法。

3、重复编码。

- 现象：页面显示编码后的字面表示。
- 原因：同一值经过多次相同转换。
- 解决：明确在输出边界执行一次适当的编码。

## 六、问题与解答

**问：htmlspecialchars负责什么？**

答：使HTML特殊字符能够作为普通数据展示。

**问：它能替代URL安全检查吗？**

答：URL需要独立的协议和目的地校验。

**问：为何字符集必须一致？**

答：同一组字节在不同字符集下可能代表不同字符。

## 七、总结

- 本题要理解htmlspecialchars。
- 统一采用UTF-8并检查编码配置。
- 依据最终环境选择编码方法。
- 统一使用模板自动转义或适当的HTML编码，同时为非HTML文本环境采用对应策略。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPXSS防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
