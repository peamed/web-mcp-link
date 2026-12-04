#!/usr/bin/env bash
# 账号管理：建用户、重置密码、禁用/启用、删除、查看。
# 依赖 .deploy.env 里的 ADMIN_KEY 与 CUSTOM_DOMAIN（已 gitignore）。
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .deploy.env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.deploy.env
  set +a
fi

if [ -z "${ADMIN_KEY:-}" ] || [ -z "${CUSTOM_DOMAIN:-}" ]; then
  echo "缺少配置：请在 .deploy.env 设置 ADMIN_KEY 与 CUSTOM_DOMAIN" >&2
  exit 1
fi

BASE="https://$CUSTOM_DOMAIN"
AUTH=(-H "Authorization: Bearer $ADMIN_KEY")
JSON=(-H "Content-Type: application/json")
ID_PATTERN='^[a-f0-9]{16}$'

usage() {
  cat <<'EOF'
用法：scripts/admin.sh <命令> [参数]

  list [关键词]            列出用户（可按用户名/邮箱搜索）
  create <用户名> [邮箱]   建用户，输出初始密码（只显示一次）
  reset <用户>             重置密码，输出新密码（下次登录需再改）
  disable <用户>           禁用（该用户的设备立即断开）
  enable <用户>            启用
  delete <用户>            删除（不可恢复）
  show <用户>              查看该用户的电脑与授权应用

<用户> 可以是用户名，也可以是 16 位用户 ID。
EOF
}

api_get() { curl -fsS "$BASE$1" "${AUTH[@]}"; }
api_post() { curl -fsS -X POST "$BASE$1" "${AUTH[@]}" "${JSON[@]}" -d "${2:-{\}}"; }

# 用户名 → 用户 ID。已经是 ID 时直接返回。
resolve_user() {
  local arg="$1"
  if [[ "$arg" =~ $ID_PATTERN ]]; then
    printf '%s' "$arg"
    return
  fi
  local id
  id="$(api_get "/admin/api/users?page=1&q=$arg" | node -e "
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
  const j=JSON.parse(s);
  const q=(process.argv[1]||'').toLowerCase();
  const hit=(j.users||[]).find(u=>(u.username||'').toLowerCase()===q);
  if(hit)process.stdout.write(hit.id);
});" "$arg")"
  if [ -z "$id" ]; then
    echo "找不到用户：$arg" >&2
    exit 1
  fi
  printf '%s' "$id"
}

fmt_password() {
  node -e "
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
  const j=JSON.parse(s);
  console.log('密码：' + j.password);
});"
}

cmd="${1:-}"
case "$cmd" in
  list)
    query="${2:-}"
    api_get "/admin/api/users?page=1&q=$query" | node -e "
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
  const j=JSON.parse(s);
  if(!j.users.length){console.log('（没有用户）');return;}
  console.log('共 ' + j.total + ' 个用户');
  for(const u of j.users){
    const flags=[];
    if(u.disabled)flags.push('已禁用');
    if(u.deleting)flags.push('删除中');
    if(u.mustChangePassword)flags.push('待改密码');
    const devs=(u.devices||[]).map(d=>d.name+(d.online?'(在线)':'')).join(',')||'无电脑';
    console.log('- ' + u.username + '  [' + u.id + ']  ' + devs +
      '  密钥 ' + u.keyCount + '  应用 ' + u.appCount +
      (flags.length?('  ' + flags.join('/')):''));
  }
});"
    ;;
  create)
    username="${2:-}"
    email="${3:-}"
    if [ -z "$username" ]; then usage; exit 1; fi
    if [ -n "$email" ]; then
      body="{\"username\":\"$username\",\"email\":\"$email\"}"
    else
      body="{\"username\":\"$username\"}"
    fi
    api_post "/admin/api/users" "$body" | node -e "
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
  const j=JSON.parse(s);
  console.log('已创建用户：' + j.user.username + '  [' + j.user.id + ']');
  console.log('初始密码：' + j.password + '   （只显示这一次，请立即保存）');
});"
    ;;
  reset)
    user="$(resolve_user "${2:?缺少用户}")"
    api_post "/admin/api/users/$user/reset-password" | fmt_password
    echo "提示：用户下次登录需要修改密码。"
    ;;
  disable)
    user="$(resolve_user "${2:?缺少用户}")"
    api_post "/admin/api/users/$user/disable" > /dev/null && echo "已禁用 $user"
    ;;
  enable)
    user="$(resolve_user "${2:?缺少用户}")"
    api_post "/admin/api/users/$user/enable" > /dev/null && echo "已启用 $user"
    ;;
  delete)
    user="$(resolve_user "${2:?缺少用户}")"
    printf '删除用户 %s 不可恢复，输入 yes 确认：' "$user"
    read -r answer
    if [ "$answer" != "yes" ]; then echo "已取消"; exit 1; fi
    api_post "/admin/api/users/$user/delete" '{"confirm":true}' > /dev/null && echo "已删除 $user"
    ;;
  show)
    user="$(resolve_user "${2:?缺少用户}")"
    api_get "/admin/api/users?page=1" | node -e "
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
  const id=process.argv[1];
  const j=JSON.parse(s);
  const u=(j.users||[]).find(x=>x.id===id);
  if(!u){console.log('不在第一页，请用 list 查看');return;}
  console.log('用户：' + u.username + '  [' + u.id + ']');
  console.log('邮箱：' + (u.email||'未绑定'));
  console.log('状态：' + (u.disabled?'已禁用':'正常') + (u.mustChangePassword?'（待改密码）':''));
  console.log('密钥：' + u.keyCount + '   授权应用：' + u.appCount);
  console.log('电脑：');
  if(!(u.devices||[]).length)console.log('  （无）');
  for(const d of (u.devices||[])){
    console.log('  - ' + d.name + '  ' + d.id + '  ' + (d.online?'在线':'离线') +
      '  Pi委派' + (d.delegationEnabled?'开':'关'));
  }
});" "$user"
    ;;
  ""|-h|--help|help)
    usage
    ;;
  *)
    echo "未知命令：$cmd" >&2
    usage
    exit 1
    ;;
esac
