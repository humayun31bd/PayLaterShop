@echo off
rem Regenerate generated stylesheets. Run after changing recruitment templates or any component SCSS.
cd /d %~dp0..
call E:\aiprojects\Uddipan\frontend\node_modules\.bin\tailwindcss.cmd -c scripts\rec-tailwind.config.js -i scripts\rec-tailwind.input.css -o src\recruitment-utilities.css
node scripts\scope-rec-utilities.js
node scripts\gen-dark-theme.js
