-- Each demo editor owns its RPC socket. Read its live buffer, even before :write.
vim.o.termguicolors = true
vim.o.number = true
vim.o.wrap = true
vim.o.linebreak = true
vim.o.showmode = false
vim.o.laststatus = 2
vim.o.ruler = false
vim.o.swapfile = false
vim.o.modeline = false
vim.o.fillchars = 'eob: '
vim.cmd('syntax enable')
vim.cmd('colorscheme habamax')
local function colour(group, values)
  vim.api.nvim_set_hl(0, group, values)
end
colour('Normal', { fg = '#d3d7e0', bg = '#191c22' })
colour('LineNr', { fg = '#626875' })
colour('StatusLine', { fg = '#c7cfdf', bg = '#282d37' })
colour('markdownH1', { fg = '#85e3c4', bold = true })
colour('markdownH2', { fg = '#b3c7ff', bold = true })
vim.o.statusline = '  NVIM   %t %m%= ' .. vim.env.HC_TERMINAL_ID .. '    %l:%c  '
function _G.folio()
  return vim.json.encode({
    terminal = vim.env.HC_TERMINAL_ID, name = vim.fn.expand('%:t'),
    buffer = vim.api.nvim_get_current_buf(), changed = vim.bo.modified,
    text = table.concat(vim.api.nvim_buf_get_lines(0, 0, -1, false), '\n')
  })
end
