---
layout: post
title: CTFHub eval执行Writeup
date: "2026-12-07 20:15:00 +0800"
categories: [CTF, CTFHub, Web]
tags: [ctfhub, rce, web]
---

## 一、学习环境

- 靶机：CTFHub技能树RCE eval执行
- 地址：http://challenge-62f656e42fd876dd.sandbox.ctfhub.com:10800
- 本地环境：OWASP BWA，192.168.216.129

## 二、题目信息

- 平台：CTFHub
- 题型：Web，代码执行
- 考点：eval注入、REQUEST变量

## 三、解题思路

页面源码直接把逻辑贴出来了：cmd参数存在时调用eval执行它的内容。

eval接收的是php代码，不需要php标签，直接写函数调用即可。用system执行系统命令，先ls找flag，再cat读。

## 四、解题步骤

1、看源码，确认`eval($_REQUEST["cmd"])`。

2、传命令：

```
http://靶机/?cmd=system("ls /");
```

根目录看到flag开头的文件。

3、读文件：

```
http://靶机/?cmd=system("cat /flag_数字");
```

4、内容里带ctfhub{...}，提交。

## 五、踩坑记录

**坑一：payload里带了php标签**

现象：报语法错误。

原因：eval执行的是php代码片段，不是完整文件。

解决：去掉开头的php标记，直接写语句。

**坑二：分号漏了**

现象：解析失败。

原因：eval里多条语句需要分号结尾。

解决：每条语句后加分号。

**坑三：引号被过滤**

现象：函数参数传不进去。

原因：部分环境会过滤单引号。

解决：改用双引号，或者用函数返回值拼接。

## 六、问题与解答

**问：eval和system的区别。**

答：system执行系统命令，eval执行php代码；eval能做的事更多，能直接调用php函数。

**问：为什么eval很危险。**

答：它把用户输入当代码跑，等于把语言执行权交给外部，任何过滤都很难做严。

**问：REQUEST和GET的区别。**

答：REQUEST同时收GET和POST，用起来更宽松，也更容易被利用。

## 七、总结

1、看到eval就要意识到这是代码执行入口。
2、payload是php语句，不带标签，注意分号。
3、先ls再cat，flag路径不固定。
4、这类题比命令注入更直接，几乎没有绕过成本。
