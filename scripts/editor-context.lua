-- Explicit per-editor opt-in. The output contains only a local alias and timestamp.
return function(directory, roots)
  assert(directory:sub(1, 1) == "/", "Use an absolute private directory")
  if vim.g.deepblock_editor_active then error("Stop the previous editor adapter first") end
  local pane = vim.env.TMUX_PANE
  local surface = "editor"
  if pane then
    assert(pane:match("^%%%d+$"), "Invalid pane")
    surface = "pane" .. pane:sub(2)
  end
  local group = vim.api.nvim_create_augroup("DeepBlockEditor", { clear = true })
  local timer = assert(vim.uv.new_timer())
  local focused, stopped = true, false
  vim.fn.mkdir(directory, "p", 448)
  local file = directory .. "/" .. surface .. ".json"

  local function pulse()
    if stopped then return end
    local hint = {}
    if focused and vim.bo.buftype == "" and vim.api.nvim_buf_get_name(0) ~= "" then
      local root = vim.fs.root(0, ".git")
      local alias = root and roots[vim.uv.fs_realpath(root)]
      if type(alias) == "string" and #alias <= 48 and alias:match("^[%w_.-]+$") then
        hint = { at = os.time() * 1000, alias = alias }
      end
    end
    local tmp = file .. "." .. vim.fn.getpid() .. ".tmp"
    local fd = vim.uv.fs_open(tmp, "wx", 384)
    if not fd then return end
    local data = vim.json.encode(hint)
    local wrote = vim.uv.fs_write(fd, data, 0)
    vim.uv.fs_close(fd)
    if wrote == #data then vim.uv.fs_rename(tmp, file) else vim.uv.fs_unlink(tmp) end
  end
  local function stop()
    if stopped then return end
    focused = false
    pulse()
    stopped = true
    vim.g.deepblock_editor_active = nil
    timer:stop()
    timer:close()
    vim.api.nvim_del_augroup_by_id(group)
  end
  vim.api.nvim_create_autocmd({ "BufEnter", "DirChanged", "FocusGained", "FocusLost", "VimSuspend", "VimResume" }, {
    group = group,
    callback = function(event)
      if event.event == "FocusLost" or event.event == "VimSuspend" then focused = false end
      if event.event == "FocusGained" or event.event == "VimResume" then focused = true end
      pulse()
    end,
  })
  vim.api.nvim_create_autocmd("VimLeavePre", { group = group, callback = stop })
  vim.g.deepblock_editor_active = true
  timer:start(0, 3000, vim.schedule_wrap(pulse))
  return stop
end
