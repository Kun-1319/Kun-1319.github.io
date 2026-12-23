---
layout: post
title: PikachuSSRF file_get_contentsWriteup
date: "2026-12-16 11:00:00 +0800"
categories: [CTF, Pikachu, Web]
tags: [pikachu, ssrf, file-get-contents, web]
---

## 一、学习环境

- 靶机：PikachuSSRF file_get_contents
- 地址：本地Pikachu靶场，具体访问地址待核对
- 本地环境：OWASP BWA，192.168.216.129

## 二、题目信息

- 平台：Pikachu
- 题型：Web，SSRF file_get_contents
- 考点：SSRF漏洞、file_get_contents函数、协议与网络隔离

## 三、解题思路

部分功能使用PHP的file_get_contents函数直接读取传入URL的内容并展示在网页中。

该函数不仅支持HTTP流，还可能受运行时配置影响处理本地路径或其他流封装器，输入失控时兼具SSRF与文件读取风险。

## 四、解题步骤

1、确认练习场景。根据官方关卡目录找到SSRF file_get_contents，理解页面提供的功能以及需要保护的数据。

2、分析安全逻辑。检查file_get_contents等文件函数是否接收外部可控路径或URL，核实协议白名单、域名与IP过滤以及allow_url_fopen配置。

3、设计修复验证。使用虚构数据检查修复后的预期行为。

```text
示例：读取预设测试资源标识：public-notice
预期：服务端按固定映射读取允许的公开信息并安全展示
```

4、完善防护。避免把用户输入直接交给file_get_contents，改用受控HTTP客户端配合协议白名单与内网封禁。同时通过正常输入确认原功能仍可使用。本题依据公开资料整理，示例为修复验证的预期结果。

## 五、踩坑记录

1、混淆数据读取与文件读取接口。

- 现象：用支持本地路径的函数去获取远程网页内容。
- 原因：单一函数同时具备文件系统和网络访问能力。
- 解决：远程请求改用专用HTTP客户端，本地读取走白名单映射。

2、未限制返回体积与超时。

- 现象：恶意慢响应或超大文件耗尽服务器资源。
- 原因：请求缺少字节上限与读取超时设定。
- 解决：为受控出站请求设置严格超时、最大响应体和速率限制。

3、直接原样回显抓取内容。

- 现象：远端返回的异常标记或脚本直接嵌入本页面。
- 原因：缺少内容类型检查和输出编码。
- 解决：校验预期响应类型并按文本上下文安全编码后再展示。

## 六、问题与解答

**问：curl和file_get_contents引发的SSRF有何差异？**

答：前者是专用网络请求库且协议众多，后者还可能触及本地文件路径及PHP流封装器。

**问：为什么不建议直接把远程抓取结果原样输出给浏览器？**

答：既可能造成内容伪造，也可能把不可信文本带入当前站点页面触发脚本风险。

**问：业务只需读取站内几份固定资源时该怎么做？**

答：直接通过枚举键名映射到本地只读文件路径，完全避免发起动态网络请求。

## 七、总结

- 本题要理解SSRF漏洞。
- 远程请求改用专用HTTP客户端，本地读取走白名单映射。
- 为受控出站请求设置严格超时、最大响应体和速率限制。
- 避免把用户输入直接交给file_get_contents，改用受控HTTP客户端配合协议白名单与内网封禁。

参考资料：[Pikachu官方项目](https://github.com/zhuifengshaonianhanlu/pikachu)、[OWASPSSRF防护指南](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
