@echo off
chcp 65001 >nul
if exist "D:\QigongStudio\七宫动作工坊.html" (
    start "" "D:\QigongStudio\七宫动作工坊.html"
) else (
    echo 请检查 D:\QigongStudio 目录中的七宫动作工坊.html
    pause
)
