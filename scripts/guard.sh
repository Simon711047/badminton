#!/usr/bin/env bash
# 檢查自動改版只動到允許的檔案。用法：guard.sh <已套用並 git add 過修改的資料夾>
set -euo pipefail
cd "$1"
allowed='^(src/|public/|tests/unit/)'
protected='^(src/firebase-config\.js|src/lib/firebase\.js|src/ui/(Admin|Register|Login)\.jsx)$'
git diff --cached --quiet && { echo '沒有任何修改'; exit 1; }
while IFS= read -r -d '' file; do
  [[ "$file" =~ $allowed ]] || { echo "不允許修改：$file"; exit 1; }
  [[ "$file" =~ $protected ]] && { echo "受保護的檔案：$file"; exit 1; }
done < <(git diff --cached --name-only --no-renames -z)
git diff --cached --raw --no-renames | awk '$2 != "100644" && $2 != "000000" { bad = 1 } END { exit bad }' || { echo '不允許連結或可執行檔'; exit 1; }
lines=$(git diff --cached --numstat --no-renames | awk '{ n += $1 + $2 } END { print n + 0 }')
[ "$lines" -le 1500 ] || { echo "一次改太多：$lines 行"; exit 1; }
echo "檢查通過，共 $lines 行"
