---
layout: post
title: CTFHub文件上传MIME绕过Writeup
date: "2026-12-02 14:05:00 +0800"
categories: [CTF, CTFHub, Web]
tags: [ctfhub, upload, web]
---

## 一、学习环境

- 靶机：CTFHub技能树文件上传MIME绕过
- 地址：http://challenge-308fec2010c5b194.sandbox.ctfhub.com:10800
- 本地环境：OWASP BWA，192.168.216.129

## 二、题目信息

- 平台：CTFHub
- 题型：Web，文件上传
- 考点：Content-Type校验绕过、multipart手工构造

## 三、解题思路

这题服务端检查的是请求里每个part的Content-Type，只允许image开头。

文件名可以随便写，关键是请求头里的类型。curl的-F参数支持手工指定type，把php文件的类型写成image/png，检查就过了。

服务端并不看文件真实内容，所以扩展名和内容都不用伪装。

## 四、解题步骤

1、确认拦截规则。传php文件，类型是默认的application/octet-stream，被拒绝。

2、改成图片类型再传：

```
curl -F "file=@shell.php;type=image/png" -F "submit=Submit" http://靶机/
```

3、回显给出upload/shell.php，说明文件名没被校验。

4、执行命令：

```
http://靶机/upload/shell.php?c=ls /var/www/html
```

5、cat随机名flag文件，拿到ctfhub{...}，提交。

## 五、踩坑记录

**坑一：只改文件后缀**

现象：把shell.php改名成shell.png类型还是被拒。

原因：服务端读的是请求头里的Content-Type，不是文件名。

解决：改请求头，用curl的type参数或者Burp改包。

**坑二：类型写成image但内容不匹配文件头**

现象：有的环境还会读文件头，只看类型不够。

原因：更严的校验会解析文件内容，判断是不是真图片。

解决：那属于文件头检查题，需要加GIF89a之类的前缀，这题不用。

**坑三：Burp改包找不到类型字段**

现象：在Burp里翻不到Content-Type。

原因：multipart里每个part都有自己的头，容易忽略。

解决：在文件内容上方的`Content-Type:`那一行改，别改整个请求的Content-Type。

## 六、问题与解答

**问：MIME是什么。**

答：请求里声明文件类型的字段，浏览器上传时按扩展名自动填，服务端可以据此判断文件种类。

**问：为什么改MIME就过了。**

答：服务端只信客户端声明，没有真正解析文件内容，声明可以伪造。

**问：和文件头检查的区别。**

答：MIME只看请求头，文件头检查会读文件开头的magic bytes，后者更难绕。

## 七、总结

1、上传题的校验点分三类：前端、请求头、文件内容，先判断属于哪类。
2、请求头校验用改Content-Type绕过，成本最低。
3、文件名和内容在这题都不用伪装，别把简单题做复杂。
4、拿shell后的步骤和前几道一致。
