-- An annotated, read-only walk through code snippets. Stock Neovim, no plugins.
-- nvim -u NONE -i NONE -n -R --cmd 'set nomodeline' -c 'luafile walk.lua' -- walk.json

local api, fn, uv = vim.api, vim.fn, vim.uv
local CONTEXT = 300 -- lines above a snippet that inform its syntax colors
local MAX_COLOR_COL = 1000
local MAX_SOURCE = 8 * 1024 * 1024

local paint, notes = api.nvim_create_namespace('walk.paint'), api.nvim_create_namespace('walk.notes')
local walk -- the manifest, plus root resolved
local buf -- the walkthrough buffer
local rows = {} -- buffer row -> { step = index, kind = head|why|pad|code|gap, line = source line }
local current = 1
local source -- the step whose file is open, if any
local saved -- walkthrough view to restore on the way back
local digits = 3

_G.Walk = {} -- called from the statuscolumn, winbar and statusline

-- Manifest and files ---------------------------------------------------------

local function check(ok, message)
  if not ok then error(message, 0) end
end

local function split(text)
  local lines = vim.split(text, '\n', { plain = true })
  for i, line in ipairs(lines) do
    lines[i] = line:gsub('\r$', '')
  end
  return lines
end

local function read(path)
  local file = io.open(path, 'rb')
  if not file then return end
  local text = file:read('*a')
  file:close()
  return text
end

local function load_manifest(path)
  local text = path ~= '' and read(path)
  check(text, 'The manifest could not be read.')
  local ok, data = pcall(vim.json.decode, text, { luanil = { object = true, array = true } })
  check(ok and type(data) == 'table', 'The manifest is not valid JSON.')
  check(data.version == 1, 'This viewer reads manifest version 1.')
  check(type(data.title) == 'string', 'The manifest needs a title.')
  check(type(data.root) == 'string', 'The manifest needs a root.')
  check(type(data.steps) == 'table' and #data.steps >= 1 and #data.steps <= 20, 'A walk needs 1 to 20 steps.')

  local function whole(n) return type(n) == 'number' and n >= 1 and n % 1 == 0 end
  for i, step in ipairs(data.steps) do
    local at = 'Step ' .. i .. ': '
    check(type(step) == 'table', at .. 'not an object.')
    check(type(step.path) == 'string' and step.path ~= '' and not step.path:find('%c'), at .. 'bad path.')
    check(type(step.why) == 'string' and type(step.code) == 'string', at .. 'needs why and code.')
    check(whole(step.start) and whole(step['end']), at .. 'bad line range.')
    step.lines = split(step.code)
    check(#step.lines == step['end'] - step.start + 1, at .. 'code does not fit its line range.')
    digits = math.max(digits, #tostring(step['end']))
  end
  data.title = data.title:gsub('%c', ' ')
  data.root = uv.fs_realpath(data.root) or data.root
  return data
end

local function matches(step, lines, at)
  for i, line in ipairs(step.lines) do
    if lines[at + i - 1] ~= line then return false end
  end
  return true
end

-- Compare a snippet with the file on disk. Sets:
--   real   safe path to open, nil if there is none
--   line   where the snippet starts now (its captured start if unknown)
--   exact  the captured code is really there
--   drift  short description of what differs, nil if nothing does
-- Returns the lines above the snippet, for syntax context.
local function inspect(step)
  step.real, step.line, step.exact, step.drift = nil, step.start, false, nil
  local real = uv.fs_realpath(walk.root .. '/' .. step.path)
  if not real then
    step.drift = 'file missing'
    return {}
  end
  if not vim.startswith(real, walk.root .. '/') then
    step.drift = 'file is outside the repo'
    return {}
  end
  local stat = uv.fs_stat(real)
  local text = stat and stat.type == 'file' and stat.size <= MAX_SOURCE and read(real)
  if not text then
    step.drift = 'file could not be checked'
    return {}
  end

  step.real = real
  local lines = split((text:gsub('\n$', '')))
  if not matches(step, lines, step.start) then
    local found, count = nil, 0
    for at = 1, #lines - #step.lines + 1 do
      if matches(step, lines, at) then
        found, count = at, count + 1
      end
    end
    if count ~= 1 then
      step.drift = 'changed since capture'
      return {}
    end
    step.line, step.drift = found, 'now at line ' .. found
  end
  step.exact = true
  return vim.list_slice(lines, math.max(1, step.line - CONTEXT), step.line - 1)
end

-- Drawing --------------------------------------------------------------------

local function set_colors()
  local dark = vim.o.background == 'dark'
  local hue = dark and 'NvimLight' or 'NvimDark'
  local tone = dark and 'NvimDarkGrey3' or 'NvimLightGrey2'
  local dim = dark and 'NvimLightGrey4' or 'NvimDarkGrey4'
  local function hl(name, spec) api.nvim_set_hl(0, name, spec) end
  local function ink(name, bright, dull) return { fg = hue .. name, ctermfg = dark and bright or dull } end

  hl('Normal', {}) -- let the terminal's own background through
  hl('CursorLine', { bg = tone })
  hl('Statement', ink('Magenta', 13, 5))
  hl('PreProc', ink('Magenta', 13, 5))
  hl('Type', ink('Yellow', 11, 3))
  hl('Constant', ink('Yellow', 11, 3))

  hl('WalkActive', { fg = hue .. 'Blue', ctermfg = dark and 12 or 4, bold = true })
  hl('WalkRail', { link = 'LineNr' })
  hl('WalkDim', { fg = dim, ctermfg = 8 })
  hl('WalkFile', { bold = true })
  hl('WalkCode', ink('Cyan', 14, 6))
  hl('WalkDrift', ink('Yellow', 11, 3))
  hl('WalkBar', { bg = tone })
  hl('WalkBarBold', { bg = tone, bold = true })
  hl('WalkBarDim', { fg = dim, bg = tone, ctermfg = 8 })
  hl('WinBar', { link = 'WalkBar' })
  hl('StatusLine', { link = 'WalkBar' })
end

local function mark(row, from, to, group)
  api.nvim_buf_set_extmark(buf, paint, row - 1, from, { end_col = to, hl_group = group })
end

-- Borrow Vim's regex syntax from a scratch buffer: stock files cover nearly every
-- language, and several languages can then share the one walkthrough buffer.
local function color(step, context)
  local scratch = api.nvim_create_buf(false, true)
  api.nvim_buf_set_lines(scratch, 0, -1, false, vim.list_extend(vim.list_slice(context), step.lines))
  pcall(api.nvim_buf_call, scratch, function()
    local filetype, on_detect = vim.filetype.match({ buf = scratch, filename = step.path })
    if not filetype then return end
    if on_detect then on_detect(scratch) end
    vim.bo.syntax = filetype
    vim.cmd('syntax sync fromstart')
    for i, line in ipairs(step.lines) do
      local last = math.min(#line, MAX_COLOR_COL)
      local group, from = '', 0
      for col = 1, last + 1 do
        local id = col <= last and fn.synIDtrans(fn.synID(#context + i, col, 1)) or 0
        local name = id > 0 and fn.synIDattr(id, 'name') or ''
        if name ~= group then
          if group ~= '' then mark(step.code_row + i - 1, from, col - 1, group) end
          group, from = name, col - 1
        end
      end
    end
  end)
  api.nvim_buf_delete(scratch, { force = true })
end

local function show_drift(index, step)
  api.nvim_buf_del_extmark(buf, notes, index)
  if not step.drift then return end
  local text = '! ' .. step.drift .. ' · showing the captured code'
  api.nvim_buf_set_extmark(buf, notes, step.row - 1, 0, { id = index, virt_lines = { { { text, 'WalkDrift' } } } })
end

local function refresh()
  for i, step in ipairs(walk.steps) do
    inspect(step)
    show_drift(i, step)
  end
end

local function render()
  local text = {}
  local function add(line, step, kind, number)
    text[#text + 1] = line
    rows[#text] = { step = step, kind = kind, line = number }
    return #text
  end

  for i, step in ipairs(walk.steps) do
    if i > 1 then add('', i - 1, 'gap') end
    local range = step.start == step['end'] and step.start or (step.start .. '-' .. step['end'])
    step.row = add(step.path .. ':' .. range, i, 'head')
    local why = vim.trim(step.why)
    if why ~= '' then
      for _, line in ipairs(split(why)) do
        add(line, i, 'why')
      end
    end
    add('', i, 'pad')
    step.code_row = #text + 1
    for n, line in ipairs(step.lines) do
      add(line, i, 'code', step.start + n - 1)
    end
  end
  api.nvim_buf_set_lines(buf, 0, -1, false, text)
  vim.bo[buf].modifiable = false

  for row, info in ipairs(rows) do
    if info.kind == 'why' then
      for from, to in text[row]:gmatch('()`[^`]+`()') do
        mark(row, from - 1, to - 1, 'WalkCode')
      end
    end
  end
  for i, step in ipairs(walk.steps) do
    local dir = #(step.path:match('^.*/') or '')
    mark(step.row, 0, dir, 'WalkDim')
    mark(step.row, dir, #step.path, 'WalkFile')
    mark(step.row, #step.path, #text[step.row], 'WalkDim')
    color(step, inspect(step))
    show_drift(i, step)
  end
end

-- Gutter and bars ------------------------------------------------------------

local function gutter(active, label, group)
  label = tostring(label)
  local pad = (' '):rep(digits - api.nvim_strwidth(label))
  return ('%%#%s#▎%%#%s#%s%s  '):format(active and 'WalkActive' or 'WalkRail', group or 'WalkDim', pad, label)
end

-- `active` is baked into the option value, so changing step redraws the rail.
function Walk.gutter(active)
  local info = rows[vim.v.lnum]
  if not info or info.kind == 'gap' then return '' end
  local on, label, group = info.step == active, '', nil
  if info.kind == 'code' then
    label = vim.v.virtnum == 0 and info.line or vim.v.virtnum > 0 and '↪' or ''
  elseif info.kind == 'head' and vim.v.virtnum == 0 then
    label, group = info.step, on and 'WalkActive' or 'WalkDim'
  end
  return gutter(on, label, group)
end

function Walk.source_gutter()
  if not source then return '' end
  local line = vim.v.lnum
  local inside = source.exact and line >= source.line and line < source.line + #source.lines
  return gutter(inside, vim.v.virtnum == 0 and line or vim.v.virtnum > 0 and '↪' or '')
end

local function escape(text)
  return (text:gsub('%%', '%%%%'))
end

function Walk.winbar()
  local left = source and source.path or walk.title
  local right = source and (source.drift or 'source') or (current .. ' / ' .. #walk.steps)
  return ('%%#WalkBarBold# %%<%s%%#WalkBar#%%=%%#WalkBarDim#  %s '):format(escape(left), right)
end

function Walk.statusline()
  local row = api.nvim_win_get_cursor(0)[1]
  local step = source or walk.steps[current]
  local line = source and row or rows[row] and rows[row].line or step.start
  local keys = source and { 'b', 'back', 'q', 'close' } or { 'n/p', 'step', 'enter', 'source', 'q', 'close' }
  local hints = {}
  for i = 1, #keys, 2 do
    hints[#hints + 1] = ('%%#WalkBarBold#%s %%#WalkBarDim#%s'):format(keys[i], keys[i + 1])
  end
  local place = escape(vim.fs.basename(step.path)) .. ':' .. line
  return ('%%#WalkBarDim# %%<%s%%=  %s '):format(place, table.concat(hints, '   '))
end

-- Moving around --------------------------------------------------------------

local function map(target, keys, action, opts)
  opts = vim.tbl_extend('force', { buffer = target, nowait = true, silent = true }, opts or {})
  for _, key in ipairs(keys) do
    vim.keymap.set('n', key, action, opts)
  end
end

local function map_common(target)
  map(target, { 'q' }, function() vim.cmd('qa!') end)
  -- Move by screen line, since long lines wrap. Counts still move by real lines.
  map(target, { 'j', '<Down>' }, function() return vim.v.count == 0 and 'gj' or 'j' end, { expr = true })
  map(target, { 'k', '<Up>' }, function() return vim.v.count == 0 and 'gk' or 'k' end, { expr = true })
end

local function say(text)
  api.nvim_echo({ { text, 'WalkDim' } }, false, {})
end

-- Window options can follow the buffer, so set them all on every switch.
local function dress(statuscolumn)
  local options = {
    number = true, relativenumber = false, numberwidth = digits + 3, statuscolumn = statuscolumn,
    signcolumn = 'no', foldcolumn = '0', foldenable = false, list = false, spell = false,
    wrap = true, linebreak = true, breakindent = true, smoothscroll = true,
    cursorline = true, cursorlineopt = 'line',
    winbar = '%!v:lua.Walk.winbar()', statusline = '%!v:lua.Walk.statusline()',
  }
  for name, value in pairs(options) do
    vim.wo[name] = value
  end
end

local function dress_walk()
  dress(('%%!v:lua.Walk.gutter(%d)'):format(current))
end

local function track()
  local info = rows[api.nvim_win_get_cursor(0)[1]]
  if info and info.step ~= current then
    current = info.step
    vim.wo.statuscolumn = ('%%!v:lua.Walk.gutter(%d)'):format(current)
  end
  vim.cmd('redrawstatus')
end

local function go(delta)
  local target = math.max(1, math.min(#walk.steps, current + delta))
  if target == current and delta > 0 then return say('That was the last step.') end
  say('')
  api.nvim_win_set_cursor(0, { walk.steps[target].row, 0 })
  vim.cmd('normal! zt')
  track()
end

local walk_digits
local function back()
  source, digits = nil, walk_digits
  api.nvim_win_set_buf(0, buf)
  dress_walk()
  fn.winrestview(saved)
  vim.cmd('clearjumps')
  refresh()
end

local function open_source()
  local info = rows[api.nvim_win_get_cursor(0)[1]]
  local step = walk.steps[info.step]
  refresh()
  if not step.exact then return say('Cannot open source: ' .. step.drift .. '.') end

  saved = fn.winsaveview()
  local line = step.line + (info.line or step.start) - step.start
  local target = fn.bufadd(step.real) -- takes the name literally, unlike :edit
  source = step
  api.nvim_win_set_buf(0, target)
  vim.bo[target].bufhidden = 'wipe' -- reread from disk next time
  vim.bo[target].modifiable = false
  vim.bo[target].tabstop = 4

  local count = api.nvim_buf_line_count(target)
  digits = math.max(3, #tostring(count))
  dress('%!v:lua.Walk.source_gutter()')
  api.nvim_win_set_cursor(0, { math.min(line, count), 0 })
  vim.cmd('normal! zz')
  map_common(target)
  map(target, { 'b', '<BS>', '<C-o>' }, back)
  say('')
end

-- Start ----------------------------------------------------------------------

for name, value in pairs({
  write = false, swapfile = false, modeline = false, laststatus = 2, cmdheight = 1,
  showmode = false, showcmd = false, ruler = false, scrolloff = 0, fillchars = 'eob: ',
  ignorecase = true, smartcase = true,
}) do
  vim.o[name] = value
end
vim.opt.shortmess:append('FIWcsS')
vim.cmd('syntax enable')
set_colors()

local manifest, original = fn.argv(0), api.nvim_get_current_buf()
buf = api.nvim_create_buf(false, true)
vim.bo[buf].tabstop = 4
api.nvim_win_set_buf(0, buf)
vim.cmd('silent! %argdelete')
api.nvim_buf_delete(original, { force = true })
map_common(buf)

local ok, result = pcall(load_manifest, manifest)
if not ok then
  api.nvim_buf_set_lines(buf, 0, -1, false, { 'This walk could not be opened.', '', tostring(result), '', 'q  close' })
  vim.bo[buf].modifiable = false
  vim.wo.wrap, vim.wo.linebreak = true, true
  return
end

walk, walk_digits = result, digits
render()
dress_walk()
map(buf, { 'n', '<Tab>' }, function() go(vim.v.count1) end)
map(buf, { 'p', '<S-Tab>' }, function() go(-vim.v.count1) end)
map(buf, { '<CR>', 'o' }, open_source)

local group = api.nvim_create_augroup('walk', {})
api.nvim_create_autocmd('CursorMoved', { group = group, buffer = buf, callback = track })
api.nvim_create_autocmd('FocusGained', { group = group, buffer = buf, callback = refresh })
-- Neovim may learn the terminal's background late, which resets the colors.
api.nvim_create_autocmd('OptionSet', { group = group, pattern = 'background', callback = set_colors })
api.nvim_create_autocmd('ColorScheme', { group = group, callback = set_colors })
say('')
