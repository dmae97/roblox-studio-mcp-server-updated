--!strict
-- Roblox Studio MCP Local Bridge Plugin (100% Free, Zero API Keys)
-- Install into Roblox Studio Plugins folder (or run `npm run setup` in the MCP repo).
-- Connects strictly to http://127.0.0.1:38890 via HttpService long-polling.

local HttpService = game:GetService("HttpService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")
local CollectionService = game:GetService("CollectionService")
local Selection = game:GetService("Selection")
local LogService = game:GetService("LogService")
local RunService = game:GetService("RunService")
local InsertService = game:GetService("InsertService")
local Lighting = game:GetService("Lighting")
local AnimationClipProvider = game:GetService("AnimationClipProvider")
local KeyframeSequenceProvider = game:GetService("KeyframeSequenceProvider")
local PhysicsService = game:GetService("PhysicsService")

local PLUGIN_VERSION = "3.1.0"
local DEFAULT_PORT = 38890

-- Live console ring buffer (captures last 200 Studio Output messages)
local MAX_CONSOLE_LOGS = 200
local consoleLogs: { { level: string, message: string, timestamp: number } } = {}

local function mapMessageType(msgType: Enum.MessageType): string
	if msgType == Enum.MessageType.MessageError then
		return "error"
	elseif msgType == Enum.MessageType.MessageWarning then
		return "warning"
	end
	return "info"
end

local logConn = LogService.MessageOut:Connect(function(message: string, msgType: Enum.MessageType)
	table.insert(consoleLogs, {
		level = mapMessageType(msgType),
		message = message,
		timestamp = os.time(),
	})
	if #consoleLogs > MAX_CONSOLE_LOGS then
		table.remove(consoleLogs, 1)
	end
end)

local toolbar = plugin:CreateToolbar("Roblox MCP (Free)")
local toggleButton = toolbar:CreateButton(
	"MCP Connect",
	"Connect Roblox Studio to your local free MCP server",
	"rbxassetid://4458901886"
)
toggleButton.ClickableWhenViewportHidden = true

local promptButton = toolbar:CreateButton(
	"AI Prompt",
	"Open built-in AI Prompt console wired to Agent CLIs (claude, agy, cursor, codex, gemini, opencode, omk)",
	"rbxassetid://4458901886"
)
promptButton.ClickableWhenViewportHidden = true

local widgetInfo = DockWidgetPluginGuiInfo.new(
	Enum.InitialDockState.Float,
	false,
	false,
	300,
	190,
	260,
	160
)
local widget = plugin:CreateDockWidgetPluginGui("RobloxStudioMCPWidget", widgetInfo)
widget.Title = "Roblox Studio MCP (Free)"

local rootFrame = Instance.new("Frame")
rootFrame.Size = UDim2.fromScale(1, 1)
rootFrame.BackgroundColor3 = Color3.fromRGB(30, 32, 38)
rootFrame.BorderSizePixel = 0
rootFrame.Parent = widget

local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 8)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = rootFrame

local padding = Instance.new("UIPadding")
padding.PaddingTop = UDim.new(0, 12)
padding.PaddingBottom = UDim.new(0, 12)
padding.PaddingLeft = UDim.new(0, 12)
padding.PaddingRight = UDim.new(0, 12)
padding.Parent = rootFrame

local statusLabel = Instance.new("TextLabel")
statusLabel.LayoutOrder = 1
statusLabel.Size = UDim2.new(1, 0, 0, 26)
statusLabel.BackgroundTransparency = 1
statusLabel.Font = Enum.Font.GothamBold
statusLabel.TextSize = 14
statusLabel.TextXAlignment = Enum.TextXAlignment.Left
statusLabel.TextColor3 = Color3.fromRGB(235, 240, 248)
statusLabel.Text = "Status: Disconnected"
statusLabel.Parent = rootFrame

local portRow = Instance.new("Frame")
portRow.LayoutOrder = 2
portRow.Size = UDim2.new(1, 0, 0, 28)
portRow.BackgroundTransparency = 1
portRow.Parent = rootFrame

local portLabel = Instance.new("TextLabel")
portLabel.Size = UDim2.new(0, 80, 1, 0)
portLabel.BackgroundTransparency = 1
portLabel.Font = Enum.Font.Gotham
portLabel.TextSize = 13
portLabel.TextXAlignment = Enum.TextXAlignment.Left
portLabel.TextColor3 = Color3.fromRGB(185, 195, 210)
portLabel.Text = "Local Port:"
portLabel.Parent = portRow

local portBox = Instance.new("TextBox")
portBox.Position = UDim2.new(0, 86, 0, 0)
portBox.Size = UDim2.new(1, -86, 1, 0)
portBox.BackgroundColor3 = Color3.fromRGB(45, 48, 58)
portBox.BorderSizePixel = 0
portBox.Font = Enum.Font.Code
portBox.TextSize = 13
portBox.TextColor3 = Color3.fromRGB(255, 255, 255)
portBox.Text = tostring(plugin:GetSetting("McpBridgePort") or DEFAULT_PORT)
portBox.ClearTextOnFocus = false
portBox.Parent = portRow

local actionRow = Instance.new("Frame")
actionRow.LayoutOrder = 3
actionRow.Size = UDim2.new(1, 0, 0, 32)
actionRow.BackgroundTransparency = 1
actionRow.Parent = rootFrame

local actionButton = Instance.new("TextButton")
actionButton.Size = UDim2.new(0.65, -3, 1, 0)
actionButton.BackgroundColor3 = Color3.fromRGB(46, 160, 67)
actionButton.BorderSizePixel = 0
actionButton.Font = Enum.Font.GothamBold
actionButton.TextSize = 12
actionButton.TextColor3 = Color3.fromRGB(255, 255, 255)
actionButton.Text = "Connect"
actionButton.Parent = actionRow

local refreshConnBtn = Instance.new("TextButton")
refreshConnBtn.Position = UDim2.new(0.65, 3, 0, 0)
refreshConnBtn.Size = UDim2.new(0.35, -3, 1, 0)
refreshConnBtn.BackgroundColor3 = Color3.fromRGB(0, 132, 214)
refreshConnBtn.BorderSizePixel = 0
refreshConnBtn.Font = Enum.Font.GothamBold
refreshConnBtn.TextSize = 12
refreshConnBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
refreshConnBtn.Text = "Refresh"
refreshConnBtn.Parent = actionRow

local logLabel = Instance.new("TextLabel")
logLabel.LayoutOrder = 4
logLabel.Size = UDim2.new(1, 0, 0, 56)
logLabel.BackgroundTransparency = 1
logLabel.Font = Enum.Font.Code
logLabel.TextSize = 11
logLabel.TextWrapped = true
logLabel.TextXAlignment = Enum.TextXAlignment.Left
logLabel.TextYAlignment = Enum.TextYAlignment.Top
logLabel.TextColor3 = Color3.fromRGB(160, 175, 195)
logLabel.Text = "100% Free Local Bridge. Enable Allow HTTP Requests if prompted."
logLabel.Parent = rootFrame

-- Built-in AI Prompt & Asset Studio Window (Roblox-Studio-Native DockWidgetPluginGui)
local AGENT_CYCLE = { "auto", "claude", "agy", "cursor", "codex", "gemini", "opencode", "omk", "pi", "mcp-inbox" }
local ASSET_PRESETS_CYCLE = {
	"sword", "axe", "staff", "sci_fi_blaster",
	"tree", "rock_cluster", "house", "tower", "portal", "campfire",
	"chest", "street_lamp", "crate_barrel",
	"vehicle_chassis", "obby_stage", "collectible_coin",
}
local ASSET_STYLES_CYCLE = { "stylized", "realistic", "scifi", "fantasy", "lowpoly" }

local savedAgent = tostring(plugin:GetSetting("McpPromptAgent") or "auto")
local agentCycleIdx = 1
for idx, id in ipairs(AGENT_CYCLE) do
	if id == savedAgent then
		agentCycleIdx = idx
		break
	end
end

local assetPresetIdx = 1
local assetStyleIdx = 1
local includePromptContext = true
local activePromptJobId: string? = nil
local promptToken = 0
local activeStudioTab = "Prompt"

-- Native Roblox Studio theme helper synced with settings().Studio.ThemeChanged
local themeBindings: { () -> () } = {}
local function themeColor(guide: Enum.StudioStyleGuideColor, fallback: Color3): Color3
	local ok, col = pcall(function()
		return settings().Studio.Theme:GetColor(guide)
	end)
	if ok and typeof(col) == "Color3" then
		return col
	end
	return fallback
end

local function bindTheme(fn: () -> ())
	table.insert(themeBindings, fn)
	fn()
end

local function applyAllThemeBindings()
	for _, fn in ipairs(themeBindings) do
		pcall(fn)
	end
end

local themeChangedConn: RBXScriptConnection? = nil
pcall(function()
	themeChangedConn = settings().Studio.ThemeChanged:Connect(applyAllThemeBindings)
end)

local promptWidgetInfo = DockWidgetPluginGuiInfo.new(
	Enum.InitialDockState.Right,
	false,
	false,
	410,
	580,
	320,
	380
)
local promptWidget = plugin:CreateDockWidgetPluginGui("RobloxStudioMCPPromptWidget", promptWidgetInfo)
promptWidget.Title = "Roblox MCP AI Prompt & Asset Studio"

local pRoot = Instance.new("Frame")
pRoot.Size = UDim2.fromScale(1, 1)
pRoot.BorderSizePixel = 0
pRoot.Parent = promptWidget
bindTheme(function()
	pRoot.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.MainBackground, Color3.fromRGB(30, 32, 38))
end)

local pLayout = Instance.new("UIListLayout")
pLayout.Padding = UDim.new(0, 6)
pLayout.SortOrder = Enum.SortOrder.LayoutOrder
pLayout.Parent = pRoot

local pPad = Instance.new("UIPadding")
pPad.PaddingTop = UDim.new(0, 8)
pPad.PaddingBottom = UDim.new(0, 8)
pPad.PaddingLeft = UDim.new(0, 8)
pPad.PaddingRight = UDim.new(0, 8)
pPad.Parent = pRoot

-- Live Studio Telemetry Bar
local telemetryBar = Instance.new("Frame")
telemetryBar.LayoutOrder = 1
telemetryBar.Size = UDim2.new(1, 0, 0, 22)
telemetryBar.BorderSizePixel = 0
telemetryBar.Parent = pRoot
bindTheme(function()
	telemetryBar.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Titlebar, Color3.fromRGB(24, 26, 32))
end)

local telemetryLabel = Instance.new("TextLabel")
telemetryLabel.Size = UDim2.new(0.60, -4, 1, 0)
telemetryLabel.Position = UDim2.fromOffset(6, 0)
telemetryLabel.BackgroundTransparency = 1
telemetryLabel.Font = Enum.Font.Code
telemetryLabel.TextSize = 10
telemetryLabel.TextXAlignment = Enum.TextXAlignment.Left
telemetryLabel.TextTruncate = Enum.TextTruncate.AtEnd
telemetryLabel.Text = "Studio: ready | Sel: 0"
telemetryLabel.Parent = telemetryBar
bindTheme(function()
	telemetryLabel.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(220, 228, 240))
end)

local syncBtn = Instance.new("TextButton")
syncBtn.Position = UDim2.new(0.60, 0, 0, 2)
syncBtn.Size = UDim2.new(0.16, -2, 1, -4)
syncBtn.BorderSizePixel = 0
syncBtn.Font = Enum.Font.GothamBold
syncBtn.TextSize = 10
syncBtn.Text = "Sync"
syncBtn.BackgroundColor3 = Color3.fromRGB(0, 128, 206)
syncBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
syncBtn.Parent = telemetryBar

local errBadgeBtn = Instance.new("TextButton")
errBadgeBtn.Position = UDim2.new(0.76, 0, 0, 2)
errBadgeBtn.Size = UDim2.new(0.24, -4, 1, -4)
errBadgeBtn.BorderSizePixel = 0
errBadgeBtn.Font = Enum.Font.GothamBold
errBadgeBtn.TextSize = 10
errBadgeBtn.Text = "Err: 0"
errBadgeBtn.BackgroundColor3 = Color3.fromRGB(52, 58, 72)
errBadgeBtn.TextColor3 = Color3.fromRGB(255, 225, 225)
errBadgeBtn.Parent = telemetryBar

-- 4-Tab Bar (Prompt | Assets | Studio | History)
local tabBar = Instance.new("Frame")
tabBar.LayoutOrder = 2
tabBar.Size = UDim2.new(1, 0, 0, 26)
tabBar.BackgroundTransparency = 1
tabBar.Parent = pRoot

local tabGrid = Instance.new("UIGridLayout")
tabGrid.CellSize = UDim2.new(0.25, -3, 1, 0)
tabGrid.CellPadding = UDim2.fromOffset(4, 0)
tabGrid.Parent = tabBar

local tabButtons: { [string]: TextButton } = {}
local tabPanes: { [string]: Frame } = {}

local function makePane(tabName: string): Frame
	local pane = Instance.new("Frame")
	pane.LayoutOrder = 3
	pane.Size = UDim2.new(1, 0, 1, -60)
	pane.BackgroundTransparency = 1
	pane.Visible = (tabName == activeStudioTab)
	pane.Parent = pRoot
	tabPanes[tabName] = pane
	return pane
end

local function switchStudioTab(target: string)
	activeStudioTab = target
	for name, pane in pairs(tabPanes) do
		pane.Visible = (name == target)
	end
	for name, btn in pairs(tabButtons) do
		if name == target then
			btn.BackgroundColor3 = Color3.fromRGB(0, 138, 224)
			btn.TextColor3 = Color3.fromRGB(255, 255, 255)
		else
			btn.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(48, 54, 66))
			btn.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(215, 225, 240))
		end
	end
end

for _, tabName in ipairs({ "Prompt", "Assets", "Studio", "History" }) do
	local tb = Instance.new("TextButton")
	tb.BorderSizePixel = 0
	tb.Font = Enum.Font.GothamBold
	tb.TextSize = 11
	tb.Text = tabName
	tb.Parent = tabBar
	tabButtons[tabName] = tb
	tb.Activated:Connect(function()
		switchStudioTab(tabName)
	end)
end
bindTheme(function()
	switchStudioTab(activeStudioTab)
end)

-- TAB 1: PROMPT
local promptPane = makePane("Prompt")
local promptLayout = Instance.new("UIListLayout")
promptLayout.Padding = UDim.new(0, 5)
promptLayout.SortOrder = Enum.SortOrder.LayoutOrder
promptLayout.Parent = promptPane

local agentRow = Instance.new("Frame")
agentRow.LayoutOrder = 1
agentRow.Size = UDim2.new(1, 0, 0, 26)
agentRow.BackgroundTransparency = 1
agentRow.Parent = promptPane

local agentBtn = Instance.new("TextButton")
agentBtn.Size = UDim2.new(0.66, -3, 1, 0)
agentBtn.BorderSizePixel = 0
agentBtn.Font = Enum.Font.GothamBold
agentBtn.TextSize = 11
agentBtn.Text = "Agent: " .. AGENT_CYCLE[agentCycleIdx]
agentBtn.Parent = agentRow
bindTheme(function()
	agentBtn.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(48, 56, 72))
	agentBtn.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(235, 240, 250))
end)

local refreshAgentsBtn = Instance.new("TextButton")
refreshAgentsBtn.Position = UDim2.new(0.66, 3, 0, 0)
refreshAgentsBtn.Size = UDim2.new(0.34, -3, 1, 0)
refreshAgentsBtn.BorderSizePixel = 0
refreshAgentsBtn.Font = Enum.Font.Gotham
refreshAgentsBtn.TextSize = 11
refreshAgentsBtn.Text = "Check CLIs"
refreshAgentsBtn.Parent = agentRow
bindTheme(function()
	refreshAgentsBtn.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(58, 66, 84))
	refreshAgentsBtn.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(215, 225, 240))
end)

local presetRow = Instance.new("Frame")
presetRow.LayoutOrder = 2
presetRow.Size = UDim2.new(1, 0, 0, 48)
presetRow.BackgroundTransparency = 1
presetRow.Parent = promptPane

local presetGrid = Instance.new("UIGridLayout")
presetGrid.CellSize = UDim2.new(0.25, -3, 0.5, -2)
presetGrid.CellPadding = UDim2.fromOffset(4, 4)
presetGrid.Parent = presetRow

local QUICK_PRESETS = {
	{ label = "Obby", text = "점프 발판, KillBrick, Checkpoint, CollectionService 태그가 있는 Obby 스테이지를 만들어줘" },
	{ label = "Combat", text = "R15 리깅(래그돌+IK) 생성하고 combo_3hit/dash 애니메이션 및 HitboxOn 마커를 적용해줘" },
	{ label = "Shop+Data", text = "pcall/BindToClose 안전한 DataStore와 서버 검증 상점 RemoteEvent 시스템을 만들어줘" },
	{ label = "NPC Boss", text = "패트롤, 추적, 공격 상태머신과 Animator가 있는 보스 NPC를 생성해줘" },
	{ label = "UI HUD", text = "모던 반응형 ScreenGui HUD를 UICorner/UIStroke/UIListLayout으로 만들어줘" },
	{ label = "Light+VFX", text = "Atmosphere/Bloom 라이팅과 파티클 VFX 및 Spatial Audio를 추가해줘" },
	{ label = "Fix Err", text = "선택된 스크립트와 콘솔 오류를 분석해서 최소 수정하고 luau_validate_script로 0 오류 검증해줘" },
	{ label = "Blender3D", text = "rust-blender-mcp로 게임용 로우폴리 판타지 대검 GLB 에셋과 4면 프리뷰를 만들어줘" },
}

local promptBox = Instance.new("TextBox")
promptBox.LayoutOrder = 4
promptBox.Size = UDim2.new(1, 0, 0, 82)
promptBox.BorderSizePixel = 0
promptBox.Font = Enum.Font.Gotham
promptBox.TextSize = 12
promptBox.PlaceholderText = "로블록스 수정/에셋 프롬프트 입력 (예: 칼날 Trail과 콤보 스킬 추가)"
promptBox.TextXAlignment = Enum.TextXAlignment.Left
promptBox.TextYAlignment = Enum.TextYAlignment.Top
promptBox.TextWrapped = true
promptBox.MultiLine = true
promptBox.ClearTextOnFocus = false
promptBox.Text = ""
promptBox.Parent = promptPane
bindTheme(function()
	promptBox.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.InputFieldBackground, Color3.fromRGB(36, 40, 50))
	promptBox.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(245, 248, 255))
	promptBox.PlaceholderColor3 = themeColor(Enum.StudioStyleGuideColor.DimmedText, Color3.fromRGB(130, 142, 165))
end)

for _, qp in ipairs(QUICK_PRESETS) do
	local pb = Instance.new("TextButton")
	pb.BorderSizePixel = 0
	pb.Font = Enum.Font.Gotham
	pb.TextSize = 10
	pb.Text = qp.label
	pb.Parent = presetRow
	bindTheme(function()
		pb.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(44, 52, 66))
		pb.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(210, 224, 245))
	end)
	pb.Activated:Connect(function()
		promptBox.Text = qp.text
		promptBox:CaptureFocus()
	end)
end

local ctxBtn = Instance.new("TextButton")
ctxBtn.LayoutOrder = 3
ctxBtn.Size = UDim2.new(1, 0, 0, 20)
ctxBtn.BackgroundColor3 = Color3.fromRGB(34, 48, 62)
ctxBtn.BorderSizePixel = 0
ctxBtn.Font = Enum.Font.Gotham
ctxBtn.TextSize = 10
ctxBtn.TextXAlignment = Enum.TextXAlignment.Left
ctxBtn.TextColor3 = Color3.fromRGB(170, 215, 255)
ctxBtn.Text = " [x] Context: Selection + Script + Console Errors"
ctxBtn.Parent = promptPane

local promptActionRow = Instance.new("Frame")
promptActionRow.LayoutOrder = 5
promptActionRow.Size = UDim2.new(1, 0, 0, 28)
promptActionRow.BackgroundTransparency = 1
promptActionRow.Parent = promptPane

local runPromptBtn = Instance.new("TextButton")
runPromptBtn.Size = UDim2.new(0.36, -2, 1, 0)
runPromptBtn.BackgroundColor3 = Color3.fromRGB(42, 155, 72)
runPromptBtn.BorderSizePixel = 0
runPromptBtn.Font = Enum.Font.GothamBold
runPromptBtn.TextSize = 11
runPromptBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
runPromptBtn.Text = "Run"
runPromptBtn.Parent = promptActionRow

local verifySelBtn = Instance.new("TextButton")
verifySelBtn.Position = UDim2.new(0.36, 2, 0, 0)
verifySelBtn.Size = UDim2.new(0.26, -2, 1, 0)
verifySelBtn.BackgroundColor3 = Color3.fromRGB(0, 132, 214)
verifySelBtn.BorderSizePixel = 0
verifySelBtn.Font = Enum.Font.GothamBold
verifySelBtn.TextSize = 10
verifySelBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
verifySelBtn.Text = "Verify Sel"
verifySelBtn.Parent = promptActionRow

local cancelPromptBtn = Instance.new("TextButton")
cancelPromptBtn.Position = UDim2.new(0.62, 2, 0, 0)
cancelPromptBtn.Size = UDim2.new(0.2, -2, 1, 0)
cancelPromptBtn.BackgroundColor3 = Color3.fromRGB(190, 62, 62)
cancelPromptBtn.BorderSizePixel = 0
cancelPromptBtn.Font = Enum.Font.GothamBold
cancelPromptBtn.TextSize = 10
cancelPromptBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
cancelPromptBtn.Text = "Cancel"
cancelPromptBtn.Parent = promptActionRow

local clearPromptBtn = Instance.new("TextButton")
clearPromptBtn.Position = UDim2.new(0.82, 2, 0, 0)
clearPromptBtn.Size = UDim2.new(0.18, -2, 1, 0)
clearPromptBtn.BackgroundColor3 = Color3.fromRGB(64, 70, 86)
clearPromptBtn.BorderSizePixel = 0
clearPromptBtn.Font = Enum.Font.Gotham
clearPromptBtn.TextSize = 10
clearPromptBtn.TextColor3 = Color3.fromRGB(230, 236, 246)
clearPromptBtn.Text = "Clear"
clearPromptBtn.Parent = promptActionRow

local promptStatusLabel = Instance.new("TextLabel")
promptStatusLabel.LayoutOrder = 6
promptStatusLabel.Size = UDim2.new(1, 0, 0, 16)
promptStatusLabel.BackgroundTransparency = 1
promptStatusLabel.Font = Enum.Font.Code
promptStatusLabel.TextSize = 10
promptStatusLabel.TextXAlignment = Enum.TextXAlignment.Left
promptStatusLabel.TextColor3 = Color3.fromRGB(150, 200, 175)
promptStatusLabel.Text = "Ready. Auto-connecting to localhost bridge..."
promptStatusLabel.Parent = promptPane

local modPathsFrame = Instance.new("ScrollingFrame")
modPathsFrame.LayoutOrder = 7
modPathsFrame.Size = UDim2.new(1, 0, 0, 24)
modPathsFrame.BackgroundTransparency = 1
modPathsFrame.BorderSizePixel = 0
modPathsFrame.ScrollBarThickness = 2
modPathsFrame.AutomaticCanvasSize = Enum.AutomaticSize.X
modPathsFrame.CanvasSize = UDim2.new(0, 0, 0, 0)
modPathsFrame.Parent = promptPane

local modPathsLayout = Instance.new("UIListLayout")
modPathsLayout.FillDirection = Enum.FillDirection.Horizontal
modPathsLayout.Padding = UDim.new(0, 4)
modPathsLayout.Parent = modPathsFrame

local outScroll = Instance.new("ScrollingFrame")
outScroll.LayoutOrder = 8
outScroll.Size = UDim2.new(1, 0, 1, -264)
outScroll.BorderSizePixel = 0
outScroll.ScrollBarThickness = 6
outScroll.CanvasSize = UDim2.new(0, 0, 0, 0)
outScroll.AutomaticCanvasSize = Enum.AutomaticSize.Y
outScroll.Parent = promptPane
bindTheme(function()
	outScroll.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.ScriptBackground, Color3.fromRGB(16, 18, 24))
end)

local outText = Instance.new("TextLabel")
outText.Size = UDim2.new(1, -10, 0, 0)
outText.Position = UDim2.fromOffset(5, 5)
outText.AutomaticSize = Enum.AutomaticSize.Y
outText.BackgroundTransparency = 1
outText.Font = Enum.Font.Code
outText.TextSize = 11
outText.TextWrapped = true
outText.TextXAlignment = Enum.TextXAlignment.Left
outText.TextYAlignment = Enum.TextYAlignment.Top
outText.Text = "AI Prompt output will stream here."
outText.Parent = outScroll
bindTheme(function()
	outText.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(215, 226, 242))
end)

-- TAB 2: ASSETS (Instant Roblox 3D + Blender 3D)
local assetsPane = makePane("Assets")
local assetsLayout = Instance.new("UIListLayout")
assetsLayout.Padding = UDim.new(0, 6)
assetsLayout.SortOrder = Enum.SortOrder.LayoutOrder
assetsLayout.Parent = assetsPane

local assetPresetBtn = Instance.new("TextButton")
assetPresetBtn.LayoutOrder = 1
assetPresetBtn.Size = UDim2.new(1, 0, 0, 28)
assetPresetBtn.BorderSizePixel = 0
assetPresetBtn.Font = Enum.Font.GothamBold
assetPresetBtn.TextSize = 11
assetPresetBtn.Text = "Preset: " .. ASSET_PRESETS_CYCLE[assetPresetIdx] .. " (click to cycle)"
assetPresetBtn.Parent = assetsPane
bindTheme(function()
	assetPresetBtn.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(48, 56, 72))
	assetPresetBtn.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(235, 240, 250))
end)

local assetStyleBtn = Instance.new("TextButton")
assetStyleBtn.LayoutOrder = 2
assetStyleBtn.Size = UDim2.new(1, 0, 0, 26)
assetStyleBtn.BorderSizePixel = 0
assetStyleBtn.Font = Enum.Font.Gotham
assetStyleBtn.TextSize = 11
assetStyleBtn.Text = "Style: " .. ASSET_STYLES_CYCLE[assetStyleIdx]
assetStyleBtn.Parent = assetsPane
bindTheme(function()
	assetStyleBtn.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(48, 56, 72))
	assetStyleBtn.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(220, 232, 248))
end)

local assetNameBox = Instance.new("TextBox")
assetNameBox.LayoutOrder = 3
assetNameBox.Size = UDim2.new(1, 0, 0, 26)
assetNameBox.BorderSizePixel = 0
assetNameBox.Font = Enum.Font.Gotham
assetNameBox.TextSize = 11
assetNameBox.PlaceholderText = "Asset Name (optional, e.g. HeroSword)"
assetNameBox.Text = ""
assetNameBox.ClearTextOnFocus = false
assetNameBox.Parent = assetsPane
bindTheme(function()
	assetNameBox.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.InputFieldBackground, Color3.fromRGB(36, 40, 50))
	assetNameBox.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(245, 248, 255))
end)

local assetScaleBox = Instance.new("TextBox")
assetScaleBox.LayoutOrder = 4
assetScaleBox.Size = UDim2.new(1, 0, 0, 26)
assetScaleBox.BorderSizePixel = 0
assetScaleBox.Font = Enum.Font.Code
assetScaleBox.TextSize = 11
assetScaleBox.PlaceholderText = "Scale (default: 1.0)"
assetScaleBox.Text = "1"
assetScaleBox.ClearTextOnFocus = false
assetScaleBox.Parent = assetsPane
bindTheme(function()
	assetScaleBox.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.InputFieldBackground, Color3.fromRGB(36, 40, 50))
	assetScaleBox.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(245, 248, 255))
end)

local spawnAssetBtn = Instance.new("TextButton")
spawnAssetBtn.LayoutOrder = 5
spawnAssetBtn.Size = UDim2.new(1, 0, 0, 32)
spawnAssetBtn.BackgroundColor3 = Color3.fromRGB(0, 145, 232)
spawnAssetBtn.BorderSizePixel = 0
spawnAssetBtn.Font = Enum.Font.GothamBold
spawnAssetBtn.TextSize = 12
spawnAssetBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
spawnAssetBtn.Text = "Spawn Roblox 3D Asset at Camera"
spawnAssetBtn.Parent = assetsPane

local blenderAssetBox = Instance.new("TextBox")
blenderAssetBox.LayoutOrder = 6
blenderAssetBox.Size = UDim2.new(1, 0, 0, 64)
blenderAssetBox.BorderSizePixel = 0
blenderAssetBox.Font = Enum.Font.Gotham
blenderAssetBox.TextSize = 11
blenderAssetBox.TextWrapped = true
blenderAssetBox.MultiLine = true
blenderAssetBox.TextXAlignment = Enum.TextXAlignment.Left
blenderAssetBox.TextYAlignment = Enum.TextYAlignment.Top
blenderAssetBox.PlaceholderText = "Blender 3D 에셋 설명 (예: 룬 발광 홈이 있는 드래곤 대검 PBR GLB)"
blenderAssetBox.Text = ""
blenderAssetBox.ClearTextOnFocus = false
blenderAssetBox.Parent = assetsPane
bindTheme(function()
	blenderAssetBox.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.InputFieldBackground, Color3.fromRGB(36, 40, 50))
	blenderAssetBox.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(245, 248, 255))
end)

local buildBlenderBtn = Instance.new("TextButton")
buildBlenderBtn.LayoutOrder = 7
buildBlenderBtn.Size = UDim2.new(1, 0, 0, 30)
buildBlenderBtn.BackgroundColor3 = Color3.fromRGB(218, 128, 36)
buildBlenderBtn.BorderSizePixel = 0
buildBlenderBtn.Font = Enum.Font.GothamBold
buildBlenderBtn.TextSize = 11
buildBlenderBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
buildBlenderBtn.Text = "Build 3D Mesh in Blender (GLB)"
buildBlenderBtn.Parent = assetsPane

local assetStatusLabel = Instance.new("TextLabel")
assetStatusLabel.LayoutOrder = 8
assetStatusLabel.Size = UDim2.new(1, 0, 0, 48)
assetStatusLabel.BackgroundTransparency = 1
assetStatusLabel.Font = Enum.Font.Code
assetStatusLabel.TextSize = 10
assetStatusLabel.TextWrapped = true
assetStatusLabel.TextXAlignment = Enum.TextXAlignment.Left
assetStatusLabel.TextYAlignment = Enum.TextYAlignment.Top
assetStatusLabel.Text = "16 certified procedural Roblox presets + Blender rust-blender-mcp bridge."
assetStatusLabel.Parent = assetsPane
bindTheme(function()
	assetStatusLabel.TextColor3 = themeColor(Enum.StudioStyleGuideColor.DimmedText, Color3.fromRGB(165, 180, 200))
end)

-- TAB 3: STUDIO QUICK ACTIONS
local studioPane = makePane("Studio")
local studioGrid = Instance.new("UIGridLayout")
studioGrid.CellSize = UDim2.new(0.5, -3, 0, 34)
studioGrid.CellPadding = UDim2.fromOffset(6, 6)
studioGrid.Parent = studioPane

local studioInfoLabel = Instance.new("TextLabel")
studioInfoLabel.LayoutOrder = 99
studioInfoLabel.Size = UDim2.new(1, 0, 0, 40)
studioInfoLabel.BackgroundTransparency = 1
studioInfoLabel.Font = Enum.Font.Code
studioInfoLabel.TextSize = 10
studioInfoLabel.TextWrapped = true
studioInfoLabel.Text = "Desktop GUI URL: http://127.0.0.1:38890/ui"
studioInfoLabel.Parent = studioPane
bindTheme(function()
	studioInfoLabel.TextColor3 = themeColor(Enum.StudioStyleGuideColor.DimmedText, Color3.fromRGB(170, 185, 205))
end)

-- TAB 4: HISTORY
local historyPane = makePane("History")
local historyRefreshBtn = Instance.new("TextButton")
historyRefreshBtn.Size = UDim2.new(1, 0, 0, 26)
historyRefreshBtn.BorderSizePixel = 0
historyRefreshBtn.Font = Enum.Font.GothamBold
historyRefreshBtn.TextSize = 11
historyRefreshBtn.Text = "Refresh History"
historyRefreshBtn.Parent = historyPane
bindTheme(function()
	historyRefreshBtn.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(52, 60, 74))
	historyRefreshBtn.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(235, 240, 250))
end)

local historyScroll = Instance.new("ScrollingFrame")
historyScroll.Position = UDim2.fromOffset(0, 32)
historyScroll.Size = UDim2.new(1, 0, 1, -34)
historyScroll.BorderSizePixel = 0
historyScroll.ScrollBarThickness = 5
historyScroll.AutomaticCanvasSize = Enum.AutomaticSize.Y
historyScroll.CanvasSize = UDim2.new(0, 0, 0, 0)
historyScroll.Parent = historyPane
bindTheme(function()
	historyScroll.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.ScriptBackground, Color3.fromRGB(18, 20, 26))
end)

local historyListLayout = Instance.new("UIListLayout")
historyListLayout.Padding = UDim.new(0, 4)
historyListLayout.Parent = historyScroll

local function getPort(): number
	local parsed = tonumber(portBox.Text)
	if parsed and parsed >= 1024 and parsed <= 65535 then
		return math.floor(parsed)
	end
	return DEFAULT_PORT
end

local function baseUrl(): string
	return "http://127.0.0.1:" .. tostring(getPort())
end

local function setStatus(text: string, color: Color3)
	statusLabel.Text = text
	statusLabel.TextColor3 = color
end

local function setLog(text: string)
	logLabel.Text = text
end

-- Instance path helpers (slash-only so dots inside names like "Rig_v1.2" stay intact)
local function splitPath(pathStr: string): { string }
	local parts = {}
	for seg in string.gmatch(pathStr, "[^/]+") do
		table.insert(parts, seg)
	end
	return parts
end

local function splitEnumPath(enumStr: string): { string }
	local parts = {}
	for seg in string.gmatch(enumStr, "[^/%.]+") do
		table.insert(parts, seg)
	end
	return parts
end

local function resolveInstance(pathStr: string?): Instance?
	if not pathStr or pathStr == "" or pathStr == "game" or pathStr == "DataModel" then
		return game
	end
	local segments = splitPath(pathStr)
	local idx = 1
	if segments[1] == "game" or segments[1] == "DataModel" then
		idx = 2
	end
	local current: Instance = game
	if idx <= #segments then
		local first = segments[idx]
		local okSvc, svc = pcall(function()
			return game:GetService(first)
		end)
		if okSvc and svc then
			current = svc
			idx += 1
		end
	end
	for i = idx, #segments do
		local child = current:FindFirstChild(segments[i])
		if not child then
			return nil
		end
		current = child
	end
	return current
end

local function getInstancePath(inst: Instance): string
	if inst == game then
		return "game"
	end
	local parts = {}
	local cur: Instance? = inst
	while cur and cur ~= game do
		table.insert(parts, 1, cur.Name)
		cur = cur.Parent
	end
	return table.concat(parts, "/")
end

local function ensureParentPath(parentPath: string): Instance
	local existing = resolveInstance(parentPath)
	if existing then
		return existing
	end
	local segments = splitPath(parentPath)
	local idx = 1
	if segments[1] == "game" or segments[1] == "DataModel" then
		idx = 2
	end
	local current: Instance = game
	if idx <= #segments then
		local okSvc, svc = pcall(function()
			return game:GetService(segments[idx])
		end)
		if okSvc and svc then
			current = svc
			idx += 1
		end
	end
	for i = idx, #segments do
		local name = segments[i]
		local nextChild = current:FindFirstChild(name)
		if not nextChild then
			local folder = Instance.new("Folder")
			folder.Name = name
			folder.Parent = current
			nextChild = folder
		end
		current = nextChild
	end
	return current
end

-- Property deserialization for Vector3, Vector2, Color3, UDim2, CFrame, Enum, BrickColor, InstanceRef, sequences
local function decodeValue(val: any): any
	if typeof(val) ~= "table" then
		return val
	end
	if typeof(val.InstanceRef) == "string" then
		return resolveInstance(val.InstanceRef)
	end
	if val.Vector3 and typeof(val.Vector3) == "table" then
		return Vector3.new(val.Vector3[1] or 0, val.Vector3[2] or 0, val.Vector3[3] or 0)
	end
	if val.Vector2 and typeof(val.Vector2) == "table" then
		return Vector2.new(val.Vector2[1] or 0, val.Vector2[2] or 0)
	end
	if val.Color3 and typeof(val.Color3) == "table" then
		local r, g, b = val.Color3[1] or 0, val.Color3[2] or 0, val.Color3[3] or 0
		if r > 1 or g > 1 or b > 1 then
			return Color3.fromRGB(r, g, b)
		end
		return Color3.new(r, g, b)
	end
	if val.UDim2 and typeof(val.UDim2) == "table" then
		return UDim2.new(val.UDim2[1] or 0, val.UDim2[2] or 0, val.UDim2[3] or 0, val.UDim2[4] or 0)
	end
	if val.UDim and typeof(val.UDim) == "table" then
		return UDim.new(val.UDim[1] or 0, val.UDim[2] or 0)
	end
	if val.Rect and typeof(val.Rect) == "table" then
		return Rect.new(val.Rect[1] or 0, val.Rect[2] or 0, val.Rect[3] or 0, val.Rect[4] or 0)
	end
	if val.NumberRange and typeof(val.NumberRange) == "table" then
		return NumberRange.new(val.NumberRange[1] or 0, val.NumberRange[2] or val.NumberRange[1] or 0)
	end
	if val.NumberSequence and typeof(val.NumberSequence) == "table" then
		local kps = {}
		for _, kp in ipairs(val.NumberSequence) do
			table.insert(kps, NumberSequenceKeypoint.new(kp[1] or 0, kp[2] or 0, kp[3] or 0))
		end
		return NumberSequence.new(kps)
	end
	if val.ColorSequence and typeof(val.ColorSequence) == "table" then
		local kps = {}
		for _, kp in ipairs(val.ColorSequence) do
			local c = kp[2]
			local col = if typeof(c) == "table" then Color3.fromRGB(c[1] or 255, c[2] or 255, c[3] or 255) else Color3.new(1, 1, 1)
			table.insert(kps, ColorSequenceKeypoint.new(kp[1] or 0, col))
		end
		return ColorSequence.new(kps)
	end
	if val.PhysicalProperties and typeof(val.PhysicalProperties) == "table" then
		return PhysicalProperties.new(
			val.PhysicalProperties[1] or 0.7,
			val.PhysicalProperties[2] or 0.3,
			val.PhysicalProperties[3] or 0.5,
			val.PhysicalProperties[4] or 1,
			val.PhysicalProperties[5] or 1
		)
	end
	if val.CFrameLookAt and typeof(val.CFrameLookAt) == "table" then
		local eye = val.CFrameLookAt.eye or { 0, 0, 0 }
		local target = val.CFrameLookAt.target or { 0, 0, -1 }
		return CFrame.lookAt(
			Vector3.new(eye[1] or 0, eye[2] or 0, eye[3] or 0),
			Vector3.new(target[1] or 0, target[2] or 0, target[3] or -1)
		)
	end
	if val.CFrameAngles and typeof(val.CFrameAngles) == "table" then
		return CFrame.fromEulerAnglesXYZ(val.CFrameAngles[1] or 0, val.CFrameAngles[2] or 0, val.CFrameAngles[3] or 0)
	end
	if val.CFrameEuler and typeof(val.CFrameEuler) == "table" then
		local p = val.CFrameEuler.position or { 0, 0, 0 }
		local r = val.CFrameEuler.eulerXYZ or { 0, 0, 0 }
		return CFrame.new(p[1] or 0, p[2] or 0, p[3] or 0) * CFrame.fromEulerAnglesXYZ(r[1] or 0, r[2] or 0, r[3] or 0)
	end
	if val.CFrame and typeof(val.CFrame) == "table" then
		return CFrame.new(table.unpack(val.CFrame))
	end
	if typeof(val.BrickColor) == "string" then
		return BrickColor.new(val.BrickColor)
	end
	if typeof(val.Enum) == "string" then
		local parts = splitEnumPath(val.Enum)
		if parts[1] == "Enum" then
			table.remove(parts, 1)
		end
		if #parts == 2 then
			local enumType = (Enum :: any)[parts[1]]
			if enumType then
				return enumType[parts[2]]
			end
		end
	end
	return val
end

local function applyProperties(inst: Instance, props: { [string]: any }): { string }
	local errors = {}
	for key, rawVal in pairs(props) do
		local ok, err = pcall(function()
			(inst :: any)[key] = decodeValue(rawVal)
		end)
		if not ok then
			table.insert(errors, key .. ": " .. tostring(err))
		end
	end
	return errors
end

local activeUndoDepth = 0
local activeRecordingId: string? = nil

local function withUndo(label: string, fn: () -> any): (boolean, any)
	if activeUndoDepth == 0 then
		pcall(function()
			activeRecordingId = ChangeHistoryService:TryBeginRecording("RobloxMCP_" .. label, label)
		end)
	end
	activeUndoDepth += 1
	local ok, result = pcall(fn)
	activeUndoDepth -= 1
	if activeUndoDepth == 0 then
		local recId = activeRecordingId
		activeRecordingId = nil
		pcall(function()
			if recId then
				ChangeHistoryService:FinishRecording(
					recId,
					if ok then Enum.FinishRecordingOperation.Commit else Enum.FinishRecordingOperation.Cancel
				)
			elseif ok then
				ChangeHistoryService:SetWaypoint(label)
			end
		end)
	end
	return ok, result
end

local function serializeTree(inst: Instance, depth: number, classFilter: string?): any
	local node: any = {
		name = inst.Name,
		className = inst.ClassName,
		path = getInstancePath(inst),
	}
	if inst:IsA("LuaSourceContainer") then
		node.isScript = true
	end
	if depth <= 0 then
		node.childCount = #inst:GetChildren()
		return node
	end
	local children = {}
	for _, child in ipairs(inst:GetChildren()) do
		if not classFilter or child:IsA(classFilter) or #child:GetChildren() > 0 then
			table.insert(children, serializeTree(child, depth - 1, classFilter))
		end
	end
	node.children = children
	return node
end

-- Command dispatch table
local handlers: { [string]: (params: any) -> any } = {}

handlers.get_tree = function(params)
	local target = resolveInstance(params.path or "game")
	if not target then
		error("Instance not found: " .. tostring(params.path))
	end
	return serializeTree(target, tonumber(params.depth) or 3, params.classFilter)
end

handlers.read_script = function(params)
	local inst = resolveInstance(params.path)
	if not inst then
		error("Script not found: " .. tostring(params.path))
	end
	if not inst:IsA("LuaSourceContainer") then
		error("Instance is not a Script/LocalScript/ModuleScript: " .. inst.ClassName)
	end
	local fullSource = (inst :: any).Source :: string
	local lines = string.split(fullSource, "\n")
	local sourceOut = fullSource
	local startLine = tonumber(params.startLine)
	local endLine = tonumber(params.endLine)
	if startLine or endLine then
		local s = math.max(1, math.floor(startLine or 1))
		local e = math.min(#lines, math.floor(endLine or #lines))
		local slice = {}
		for i = s, e do
			table.insert(slice, lines[i])
		end
		sourceOut = table.concat(slice, "\n")
	end
	return {
		path = getInstancePath(inst),
		name = inst.Name,
		className = inst.ClassName,
		totalLines = #lines,
		source = sourceOut,
	}
end

local ALLOWED_SCRIPT_TYPES: { [string]: boolean } = {
	Script = true,
	LocalScript = true,
	ModuleScript = true,
}

handlers.write_script = function(params)
	local pathStr = tostring(params.path or "")
	local source = tostring(params.source or "")
	local scriptType = tostring(params.scriptType or "Script")
	if not ALLOWED_SCRIPT_TYPES[scriptType] then
		error("scriptType must be Script, LocalScript, or ModuleScript")
	end
	local segments = splitPath(pathStr)
	if #segments < 2 then
		error("path must include parent and script name, e.g. ServerScriptService/MyScript")
	end
	local scriptName = table.remove(segments, #segments) :: string
	local parentPath = table.concat(segments, "/")

	local ok, res = withUndo("Write Script " .. scriptName, function()
		local existing = resolveInstance(pathStr)
		local targetScript: Instance
		local isNew = false
		if existing and existing:IsA("LuaSourceContainer") then
			targetScript = existing
		else
			local created = Instance.new(scriptType)
			created.Name = scriptName
			targetScript = created
			isNew = true
		end
		(targetScript :: any).Source = source
		if typeof(params.disabled) == "boolean" and targetScript:IsA("BaseScript") then
			targetScript.Disabled = params.disabled
		end
		if isNew then
			targetScript.Parent = ensureParentPath(parentPath)
		end
		return {
			path = getInstancePath(targetScript),
			className = targetScript.ClassName,
			length = #source,
		}
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.patch_script = function(params)
	local inst = resolveInstance(params.path)
	if not inst or not inst:IsA("LuaSourceContainer") then
		error("Script not found: " .. tostring(params.path))
	end
	local findStr = tostring(params.find or "")
	local replaceStr = tostring(params.replace or "")
	if findStr == "" then
		error("find must be non-empty")
	end

	local ok, res = withUndo("Patch Script " .. inst.Name, function()
		local src = (inst :: any).Source :: string
		local startIdx, endIdx = string.find(src, findStr, 1, true)
		if not startIdx or not endIdx then
			error("Pattern not found in script " .. getInstancePath(inst))
		end
		local updated = src
		local count = 0
		if params.replaceAll then
			local pos = 1
			local out = {}
			while true do
				local s, e = string.find(src, findStr, pos, true)
				if not s or not e then
					table.insert(out, string.sub(src, pos))
					break
				end
				table.insert(out, string.sub(src, pos, s - 1))
				table.insert(out, replaceStr)
				pos = e + 1
				count += 1
			end
			updated = table.concat(out)
		else
			updated = string.sub(src, 1, startIdx - 1) .. replaceStr .. string.sub(src, endIdx + 1)
			count = 1
		end
		(inst :: any).Source = updated
		return { path = getInstancePath(inst), replacements = count, length = #updated }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.create_instance = function(params)
	local className = tostring(params.className or "")
	local parentPath = tostring(params.parentPath or "Workspace")
	local ok, res = withUndo("Create " .. className, function()
		local parent = ensureParentPath(parentPath)
		local inst = Instance.new(className)
		if params.name then
			inst.Name = tostring(params.name)
		end
		local propErrors = {}
		if typeof(params.properties) == "table" then
			propErrors = applyProperties(inst, params.properties)
		end
		inst.Parent = parent
		return {
			path = getInstancePath(inst),
			name = inst.Name,
			className = inst.ClassName,
			propertyErrors = propErrors,
		}
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.set_properties = function(params)
	local inst = resolveInstance(params.path)
	if not inst then
		error("Instance not found: " .. tostring(params.path))
	end
	local ok, res = withUndo("Set Properties " .. inst.Name, function()
		local propErrors = applyProperties(inst, params.properties or {})
		return { path = getInstancePath(inst), propertyErrors = propErrors }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.delete_instance = function(params)
	local inst = resolveInstance(params.path)
	if not inst or inst == game then
		error("Deletable instance not found: " .. tostring(params.path))
	end
	local oldPath = getInstancePath(inst)
	local ok, res = withUndo("Delete " .. inst.Name, function()
		inst.Parent = nil
		return { deletedPath = oldPath }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.clone_move = function(params)
	local inst = resolveInstance(params.path)
	if not inst or inst == game then
		error("Instance not found: " .. tostring(params.path))
	end
	local ok, res = withUndo((if params.clone then "Clone " else "Move ") .. inst.Name, function()
		local target = if params.clone then inst:Clone() else inst
		if not target then
			error("Instance cannot be cloned (Archivable=false)")
		end
		if params.newName then
			target.Name = tostring(params.newName)
		end
		if params.targetParentPath then
			target.Parent = ensureParentPath(tostring(params.targetParentPath))
		end
		return { path = getInstancePath(target), className = target.ClassName }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.search_instances = function(params)
	local root = resolveInstance(params.rootPath or "game")
	if not root then
		error("Root not found: " .. tostring(params.rootPath))
	end
	local limit = tonumber(params.limit) or 50
	local nameNeedle = if params.nameContains then string.lower(tostring(params.nameContains)) else nil
	local srcNeedle = if params.sourceContains then string.lower(tostring(params.sourceContains)) else nil
	local cls = if params.className then tostring(params.className) else nil
	local results = {}

	for _, desc in ipairs(root:GetDescendants()) do
		if #results >= limit then
			break
		end
		local okMatch = true
		if cls and not desc:IsA(cls) then
			okMatch = false
		end
		if okMatch and nameNeedle and not string.find(string.lower(desc.Name), nameNeedle, 1, true) then
			okMatch = false
		end
		local matchedLines: { { line: number, text: string } }? = nil
		if okMatch and srcNeedle then
			if desc:IsA("LuaSourceContainer") then
				local src = (desc :: any).Source or ""
				if not string.find(string.lower(src), srcNeedle, 1, true) then
					okMatch = false
				else
					local lines = string.split(src, "\n")
					local hits = {}
					for lineNo, lineText in ipairs(lines) do
						if string.find(string.lower(lineText), srcNeedle, 1, true) then
							table.insert(hits, { line = lineNo, text = string.sub(lineText, 1, 200) })
							if #hits >= 10 then
								break
							end
						end
					end
					matchedLines = hits
				end
			else
				okMatch = false
			end
		end
		if okMatch then
			local entry: any = {
				name = desc.Name,
				className = desc.ClassName,
				path = getInstancePath(desc),
			}
			if matchedLines then
				entry.matchedLines = matchedLines
			end
			table.insert(results, entry)
		end
	end
	return { count = #results, matches = results }
end

handlers.run_luau = function(params)
	local code = tostring(params.code or "")
	local label = tostring(params.label or "MCP Run Luau")
	local logs = {}
	local fn, compileErr = loadstring(code)
	if not fn then
		error("Luau compile error: " .. tostring(compileErr))
	end
	local env = setmetatable({
		print = function(...)
			local parts = {}
			for i = 1, select("#", ...) do
				table.insert(parts, tostring(select(i, ...)))
			end
			table.insert(logs, table.concat(parts, "\t"))
		end,
		warn = function(...)
			local parts = {}
			for i = 1, select("#", ...) do
				table.insert(parts, tostring(select(i, ...)))
			end
			table.insert(logs, "[WARN] " .. table.concat(parts, "\t"))
		end,
	}, { __index = getfenv() })
	setfenv(fn, env)

	local ok, ret = withUndo(label, function()
		return fn()
	end)
	if not ok then
		error(tostring(ret))
	end
	return { result = if ret ~= nil then tostring(ret) else nil, logs = logs }
end

handlers.export_scripts = function(params)
	local roots = params.roots or { "ServerScriptService", "ReplicatedStorage", "StarterGui" }
	local scripts = {}
	for _, rootPath in ipairs(roots) do
		local root = resolveInstance(rootPath)
		if root then
			for _, desc in ipairs(root:GetDescendants()) do
				if desc:IsA("LuaSourceContainer") then
					table.insert(scripts, {
						path = getInstancePath(desc),
						className = desc.ClassName,
						source = (desc :: any).Source,
					})
				end
			end
		end
	end
	return { count = #scripts, scripts = scripts }
end

handlers.import_scripts = function(params)
	local list = params.scripts or {}
	local imported = {}
	local ok, err = withUndo("Import Scripts from MCP", function()
		for _, item in ipairs(list) do
			local res = handlers.write_script(item)
			table.insert(imported, res.path)
		end
	end)
	if not ok then
		error(tostring(err))
	end
	return { count = #imported, imported = imported }
end

local function encodeValue(val: any): any
	local t = typeof(val)
	if t == "string" or t == "number" or t == "boolean" then
		return val
	elseif t == "Vector3" then
		return { Vector3 = { val.X, val.Y, val.Z } }
	elseif t == "Vector2" then
		return { Vector2 = { val.X, val.Y } }
	elseif t == "Color3" then
		return { Color3 = { val.R, val.G, val.B } }
	elseif t == "UDim2" then
		return { UDim2 = { val.X.Scale, val.X.Offset, val.Y.Scale, val.Y.Offset } }
	elseif t == "UDim" then
		return { UDim = { val.Scale, val.Offset } }
	elseif t == "NumberRange" then
		return { NumberRange = { val.Min, val.Max } }
	elseif t == "Rect" then
		return { Rect = { val.Min.X, val.Min.Y, val.Max.X, val.Max.Y } }
	elseif t == "CFrame" then
		return { CFrame = { val:GetComponents() } }
	elseif t == "EnumItem" then
		return tostring(val)
	elseif t == "BrickColor" then
		return { BrickColor = val.Name }
	elseif t == "Instance" then
		return getInstancePath(val)
	end
	return tostring(val)
end

local DEFAULT_INSPECT_PROPS = {
	"Name", "ClassName", "Archivable", "Position", "Size", "CFrame", "Color",
	"Material", "Transparency", "Anchored", "CanCollide", "Shape", "Text",
	"Visible", "Enabled", "Disabled", "Value", "BackgroundColor3", "TextColor3",
}

handlers.get_properties = function(params)
	local inst = resolveInstance(params.path)
	if not inst then
		error("Instance not found: " .. tostring(params.path))
	end
	local propNames = if typeof(params.properties) == "table" and #params.properties > 0
		then params.properties
		else DEFAULT_INSPECT_PROPS
	local props: { [string]: any } = {}
	for _, propName in ipairs(propNames) do
		local ok, val = pcall(function()
			return (inst :: any)[propName]
		end)
		if ok then
			props[propName] = encodeValue(val)
		end
	end
	local attrs: { [string]: any } = {}
	for k, v in pairs(inst:GetAttributes()) do
		attrs[k] = encodeValue(v)
	end
	return {
		path = getInstancePath(inst),
		className = inst.ClassName,
		properties = props,
		attributes = attrs,
		tags = CollectionService:GetTags(inst),
	}
end

handlers.attributes = function(params)
	local inst = resolveInstance(params.path)
	if not inst then
		error("Instance not found: " .. tostring(params.path))
	end
	local action = tostring(params.action or "get")
	if action == "get" then
		local attrs: { [string]: any } = {}
		for k, v in pairs(inst:GetAttributes()) do
			attrs[k] = encodeValue(v)
		end
		return { path = getInstancePath(inst), attributes = attrs }
	end
	local ok, res = withUndo("Attributes " .. inst.Name, function()
		if action == "set" and typeof(params.attributes) == "table" then
			for k, v in pairs(params.attributes) do
				inst:SetAttribute(tostring(k), decodeValue(v))
			end
		elseif action == "delete" and params.name then
			inst:SetAttribute(tostring(params.name), nil)
		else
			error("Unsupported attributes action: " .. action)
		end
		return { path = getInstancePath(inst), action = action }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.tags = function(params)
	local action = tostring(params.action or "get_tags")
	if action == "get_tagged" then
		local tagName = tostring(params.tag or "")
		local matches = {}
		for _, inst in ipairs(CollectionService:GetTagged(tagName)) do
			table.insert(matches, { name = inst.Name, className = inst.ClassName, path = getInstancePath(inst) })
		end
		return { tag = tagName, count = #matches, instances = matches }
	end
	local inst = resolveInstance(params.path)
	if not inst then
		error("Instance not found: " .. tostring(params.path))
	end
	if action == "get_tags" then
		return { path = getInstancePath(inst), tags = CollectionService:GetTags(inst) }
	end
	local tagName = tostring(params.tag or "")
	local ok, res = withUndo("Tag " .. inst.Name, function()
		if action == "add_tag" then
			CollectionService:AddTag(inst, tagName)
		elseif action == "remove_tag" then
			CollectionService:RemoveTag(inst, tagName)
		else
			error("Unsupported tags action: " .. action)
		end
		return { path = getInstancePath(inst), tags = CollectionService:GetTags(inst) }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.selection = function(params)
	local action = tostring(params.action or "get")
	if action == "set" then
		local targets = {}
		for _, p in ipairs(params.paths or {}) do
			local inst = resolveInstance(tostring(p))
			if inst then
				table.insert(targets, inst)
			end
		end
		Selection:Set(targets)
	end
	local selected = {}
	for _, inst in ipairs(Selection:Get()) do
		table.insert(selected, { name = inst.Name, className = inst.ClassName, path = getInstancePath(inst) })
	end
	return { count = #selected, selection = selected }
end

handlers.mass_set_properties = function(params)
	local paths = params.paths or {}
	local props = params.properties or {}
	local label = tostring(params.label or "MCP Mass Set Properties")
	local ok, res = withUndo(label, function()
		local updated = {}
		local errors = {}
		for _, p in ipairs(paths) do
			local inst = resolveInstance(tostring(p))
			if not inst then
				table.insert(errors, tostring(p) .. ": not found")
			else
				local propErrs = applyProperties(inst, props)
				for _, e in ipairs(propErrs) do
					table.insert(errors, tostring(p) .. "." .. e)
				end
				table.insert(updated, getInstancePath(inst))
			end
		end
		return { updatedCount = #updated, updated = updated, errors = errors }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.bulk_create = function(params)
	local items = params.items or {}
	local label = tostring(params.label or "MCP Bulk Create")
	local ok, res = withUndo(label, function()
		local created = {}
		local errors = {}
		for _, item in ipairs(items) do
			local className = tostring(item.className or "Part")
			local parentPath = tostring(item.parentPath or "Workspace")
			local parent = ensureParentPath(parentPath)
			local okNew, inst = pcall(function()
				return Instance.new(className)
			end)
			if not okNew or not inst then
				table.insert(errors, "Failed to create " .. className)
			else
				if item.name then
					inst.Name = tostring(item.name)
				end
				if typeof(item.properties) == "table" then
					for _, e in ipairs(applyProperties(inst, item.properties)) do
						table.insert(errors, inst.Name .. "." .. e)
					end
				end
				inst.Parent = parent
				table.insert(created, getInstancePath(inst))
			end
		end
		return { count = #created, created = created, errors = errors }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.edit_script_lines = function(params)
	local inst = resolveInstance(params.path)
	if not inst or not inst:IsA("LuaSourceContainer") then
		error("Script not found: " .. tostring(params.path))
	end
	local mode = tostring(params.mode or "replace")
	local startLine = math.max(1, math.floor(tonumber(params.startLine) or 1))
	local endLine = math.max(startLine, math.floor(tonumber(params.endLine) or startLine))
	local text = tostring(params.text or "")

	local ok, res = withUndo("Edit Script Lines " .. inst.Name, function()
		local lines = string.split((inst :: any).Source :: string, "\n")
		local insertLines = if text == "" then {} else string.split(text, "\n")
		local out = {}
		if mode == "replace" then
			for i = 1, math.min(startLine - 1, #lines) do
				table.insert(out, lines[i])
			end
			for _, l in ipairs(insertLines) do
				table.insert(out, l)
			end
			for i = endLine + 1, #lines do
				table.insert(out, lines[i])
			end
		elseif mode == "insert_before" then
			for i = 1, math.min(startLine - 1, #lines) do
				table.insert(out, lines[i])
			end
			for _, l in ipairs(insertLines) do
				table.insert(out, l)
			end
			for i = startLine, #lines do
				table.insert(out, lines[i])
			end
		elseif mode == "insert_after" then
			for i = 1, math.min(endLine, #lines) do
				table.insert(out, lines[i])
			end
			for _, l in ipairs(insertLines) do
				table.insert(out, l)
			end
			for i = endLine + 1, #lines do
				table.insert(out, lines[i])
			end
		elseif mode == "delete" then
			for i = 1, #lines do
				if i < startLine or i > endLine then
					table.insert(out, lines[i])
				end
			end
		else
			error("Unsupported mode: " .. mode)
		end
		local updated = table.concat(out, "\n")
		(inst :: any).Source = updated
		return { path = getInstancePath(inst), mode = mode, totalLines = #out }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.insert_model = function(params)
	local assetId = tonumber(params.assetId)
	if not assetId then
		error("assetId must be a number")
	end
	local parentPath = tostring(params.parentPath or "Workspace")
	local stripScripts = params.stripScripts ~= false
	local ok, res = withUndo("Insert Model " .. tostring(assetId), function()
		local okLoad, container = pcall(function()
			return InsertService:LoadAsset(assetId)
		end)
		local rootInst: Instance? = nil
		local tempContainer: Instance? = nil
		if okLoad and container then
			local first = container:GetChildren()[1]
			if first then
				rootInst = first
				tempContainer = container
			else
				rootInst = container
			end
		else
			local objs = game:GetObjects("rbxassetid://" .. tostring(assetId))
			rootInst = objs[1]
		end
		if not rootInst then
			error("Could not load assetId " .. tostring(assetId))
		end
		local stripped = 0
		if stripScripts then
			for _, desc in ipairs(rootInst:GetDescendants()) do
				if desc:IsA("LuaSourceContainer") then
					desc:Destroy()
					stripped += 1
				end
			end
		end
		if params.name then
			rootInst.Name = tostring(params.name)
		end
		rootInst.Parent = ensureParentPath(parentPath)
		if tempContainer then
			tempContainer:Destroy()
		end
		if typeof(params.position) == "table" and #params.position >= 3 then
			local pos = Vector3.new(params.position[1], params.position[2], params.position[3])
			if rootInst:IsA("PVInstance") then
				rootInst:PivotTo(CFrame.new(pos))
			end
		end
		return {
			assetId = assetId,
			path = getInstancePath(rootInst),
			className = rootInst.ClassName,
			strippedScripts = stripped,
		}
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.console_output = function(params)
	local level = tostring(params.level or "all")
	local limit = math.max(1, math.min(MAX_CONSOLE_LOGS, tonumber(params.limit) or 100))
	local filtered = {}
	for i = #consoleLogs, 1, -1 do
		local entry = consoleLogs[i]
		if level == "all" or entry.level == level then
			table.insert(filtered, 1, entry)
			if #filtered >= limit then
				break
			end
		end
	end
	if params.clear then
		table.clear(consoleLogs)
	end
	return { count = #filtered, logs = filtered }
end

handlers.playtest = function(params)
	local action = tostring(params.action or "get_mode")
	local mode = "stop"
	if RunService:IsRunning() then
		mode = if RunService:IsRunMode() then "run_server" else "start_play"
	end
	if action == "get_mode" then
		return { mode = mode, isRunning = RunService:IsRunning(), isStudio = RunService:IsStudio() }
	end
	local okSvc, studioTest = pcall(function()
		return game:GetService("StudioTestService")
	end)
	if not okSvc or not studioTest then
		error("StudioTestService is unavailable in this Studio build; toggle Play/Stop manually in Studio.")
	end
	if action == "start_play" then
		task.spawn(function()
			pcall(function()
				(studioTest :: any):ExecutePlayModeAsync({})
			end)
		end)
		return { requested = "start_play", previousMode = mode }
	elseif action == "run_server" then
		task.spawn(function()
			pcall(function()
				(studioTest :: any):ExecuteRunModeAsync({})
			end)
		end)
		return { requested = "run_server", previousMode = mode }
	elseif action == "stop" then
		pcall(function()
			(studioTest :: any):EndTest({})
		end)
		return { requested = "stop", previousMode = mode }
	end
	error("Unsupported playtest action: " .. action)
end

-- v3.0 Rigging, Animation, Environment, Physics, VFX/Audio & UI Handlers

handlers.rig_inspect = function(params)
	local model = resolveInstance(params.path)
	if not model then
		error("Rig instance not found: " .. tostring(params.path))
	end
	local parts = {}
	local joints = {}
	local bones = {}
	local attachments = {}
	local constraints = {}
	local ikControls = {}
	local humanoidInfo: any = nil
	local hasAnimator = false

	for _, desc in ipairs(model:GetDescendants()) do
		if desc:IsA("BasePart") then
			table.insert(parts, {
				name = desc.Name,
				className = desc.ClassName,
				path = getInstancePath(desc),
				size = { desc.Size.X, desc.Size.Y, desc.Size.Z },
				worldCFrame = {
					position = { desc.Position.X, desc.Position.Y, desc.Position.Z },
					cframe12 = { desc.CFrame:GetComponents() },
				},
				canCollide = desc.CanCollide,
				transparency = desc.Transparency,
			})
		elseif desc:IsA("Motor6D") then
			table.insert(joints, {
				name = desc.Name,
				type = "Motor6D",
				part0 = if desc.Part0 then desc.Part0.Name else nil,
				part1 = if desc.Part1 then desc.Part1.Name else nil,
				c0 = { cframe12 = { desc.C0:GetComponents() } },
				c1 = { cframe12 = { desc.C1:GetComponents() } },
				enabled = desc.Enabled,
			})
		elseif desc:IsA("Bone") then
			table.insert(bones, {
				name = desc.Name,
				parent = if desc.Parent and desc.Parent:IsA("Bone") then desc.Parent.Name else nil,
				localCFrame = { cframe12 = { desc.CFrame:GetComponents() } },
				worldCFrame = { cframe12 = { desc.WorldCFrame:GetComponents() } },
			})
		elseif desc:IsA("Attachment") then
			table.insert(attachments, {
				name = desc.Name,
				parent = if desc.Parent then desc.Parent.Name else nil,
				cframe = { cframe12 = { desc.CFrame:GetComponents() } },
			})
		elseif desc:IsA("Constraint") then
			table.insert(constraints, {
				name = desc.Name,
				className = desc.ClassName,
				enabled = (desc :: any).Enabled,
			})
		elseif desc:IsA("IKControl") then
			table.insert(ikControls, {
				name = desc.Name,
				type = tostring(desc.Type),
				chainRoot = if desc.ChainRoot then desc.ChainRoot.Name else nil,
				endEffector = if desc.EndEffector then desc.EndEffector.Name else nil,
				smoothTime = desc.SmoothTime,
				weight = desc.Weight,
			})
		elseif desc:IsA("Humanoid") then
			humanoidInfo = {
				rigType = desc.RigType.Name,
				hipHeight = desc.HipHeight,
				walkSpeed = desc.WalkSpeed,
				jumpPower = desc.JumpPower,
			}
		elseif desc:IsA("Animator") then
			hasAnimator = true
		end
	end

	return {
		path = getInstancePath(model),
		name = model.Name,
		kind = if #bones > 0 then "skinned_bone" else "motor6d",
		rigType = if humanoidInfo then humanoidInfo.rigType else nil,
		hipHeight = if humanoidInfo then humanoidInfo.hipHeight else nil,
		rootPart = if model:IsA("Model") and model.PrimaryPart then model.PrimaryPart.Name else nil,
		parts = parts,
		joints = joints,
		bones = bones,
		attachments = attachments,
		constraints = constraints,
		ikControls = ikControls,
		humanoid = humanoidInfo,
		hasAnimator = hasAnimator,
	}
end

handlers.rig_apply = function(params)
	local rigSpec = params.rigSpec
	if typeof(rigSpec) ~= "table" then
		error("rigSpec table is required")
	end
	local parentPath = tostring(params.parentPath or "Workspace")
	local modelName = tostring(params.name or rigSpec.name or "GeneratedRig")

	local ok, res = withUndo("Apply Rig " .. modelName, function()
		local parent = ensureParentPath(parentPath)
		local model = Instance.new("Model")
		model.Name = modelName

		local partsByName: { [string]: BasePart } = {}
		for _, p in ipairs(rigSpec.parts or {}) do
			local cls = tostring(p.className or "Part")
			local part = Instance.new(cls) :: BasePart
			part.Name = tostring(p.name)
			if typeof(p.size) == "table" then
				part.Size = Vector3.new(p.size[1] or 1, p.size[2] or 1, p.size[3] or 1)
			end
			if p.worldCFrame and typeof(p.worldCFrame.cframe12) == "table" then
				part.CFrame = CFrame.new(table.unpack(p.worldCFrame.cframe12))
			end
			part.Anchored = false
			part.CanCollide = p.canCollide == true
			part.Transparency = tonumber(p.transparency) or 0
			part.Parent = model
			partsByName[part.Name] = part
		end

		if rigSpec.rootPart and partsByName[rigSpec.rootPart] then
			model.PrimaryPart = partsByName[rigSpec.rootPart]
		end

		for _, att in ipairs(rigSpec.attachments or {}) do
			local attParent = partsByName[att.parent]
			if attParent then
				local a = Instance.new("Attachment")
				a.Name = tostring(att.name or "RigAttachment")
				if att.cframe and typeof(att.cframe.cframe12) == "table" then
					a.CFrame = CFrame.new(table.unpack(att.cframe.cframe12))
				end
				a.Parent = attParent
			end
		end

		local animParent: Instance? = nil
		if rigSpec.kind == "skinned_bone" then
			local bonesByName: { [string]: Bone } = {}
			local rootPart = partsByName[rigSpec.rootPart or ""]
			for _, b in ipairs(rigSpec.bones or {}) do
				local bone = Instance.new("Bone")
				bone.Name = tostring(b.name)
				if b.localCFrame and typeof(b.localCFrame.cframe12) == "table" then
					bone.CFrame = CFrame.new(table.unpack(b.localCFrame.cframe12))
				end
				if b.parent and bonesByName[b.parent] then
					bone.Parent = bonesByName[b.parent]
				elseif rootPart then
					bone.Parent = rootPart
				end
				bonesByName[bone.Name] = bone
			end
			local ctrl = Instance.new("AnimationController")
			local animator = Instance.new("Animator")
			animator.Parent = ctrl
			ctrl.Parent = model
			animParent = ctrl
		else
			for _, j in ipairs(rigSpec.joints or {}) do
				local p0 = partsByName[j.part0]
				local p1 = partsByName[j.part1]
				if p0 and p1 then
					local m = Instance.new("Motor6D")
					m.Name = tostring(j.name)
					m.Part0 = p0
					m.Part1 = p1
					if j.c0 and typeof(j.c0.cframe12) == "table" then
						m.C0 = CFrame.new(table.unpack(j.c0.cframe12))
					end
					if j.c1 and typeof(j.c1.cframe12) == "table" then
						m.C1 = CFrame.new(table.unpack(j.c1.cframe12))
					end
					m.Parent = p0
				end
			end
			local hum = Instance.new("Humanoid")
			if rigSpec.rigType == "R15" then
				hum.RigType = Enum.HumanoidRigType.R15
			elseif rigSpec.rigType == "R6" then
				hum.RigType = Enum.HumanoidRigType.R6
			end
			if tonumber(rigSpec.hipHeight) then
				hum.HipHeight = tonumber(rigSpec.hipHeight) :: number
			end
			local animator = Instance.new("Animator")
			animator.Parent = hum
			hum.Parent = model
			animParent = hum
		end

		for _, rc in ipairs(rigSpec.ragdollConstraints or {}) do
			local p0 = partsByName[rc.part0]
			local p1 = partsByName[rc.part1]
			if p0 and p1 then
				local a0 = Instance.new("Attachment")
				a0.Name = tostring(rc.jointName) .. "_RagdollA0"
				if rc.attachment0 and typeof(rc.attachment0.cframe12) == "table" then
					a0.CFrame = CFrame.new(table.unpack(rc.attachment0.cframe12))
				end
				a0.Parent = p0

				local a1 = Instance.new("Attachment")
				a1.Name = tostring(rc.jointName) .. "_RagdollA1"
				if rc.attachment1 and typeof(rc.attachment1.cframe12) == "table" then
					a1.CFrame = CFrame.new(table.unpack(rc.attachment1.cframe12))
				end
				a1.Parent = p1

				local bsc = Instance.new("BallSocketConstraint")
				bsc.Name = "Ragdoll_" .. tostring(rc.jointName)
				bsc.Attachment0 = a0
				bsc.Attachment1 = a1
				bsc.LimitsEnabled = rc.limitsEnabled ~= false
				bsc.UpperAngle = tonumber(rc.upperAngle) or 60
				bsc.TwistLimitsEnabled = rc.twistLimitsEnabled ~= false
				bsc.TwistLowerAngle = tonumber(rc.twistLowerAngle) or -30
				bsc.TwistUpperAngle = tonumber(rc.twistUpperAngle) or 30
				bsc.Enabled = false
				bsc.Parent = p0

				if rc.noCollision ~= false then
					local ncc = Instance.new("NoCollisionConstraint")
					ncc.Name = "NoCol_" .. tostring(rc.jointName)
					ncc.Part0 = p0
					ncc.Part1 = p1
					ncc.Parent = p0
				end
			end
		end

		if animParent then
			for _, ikSpec in ipairs(rigSpec.ikControls or {}) do
				local rootObj = partsByName[ikSpec.chainRoot] or model:FindFirstChild(tostring(ikSpec.chainRoot), true)
				local effObj = partsByName[ikSpec.endEffector] or model:FindFirstChild(tostring(ikSpec.endEffector), true)
				if rootObj and effObj then
					local ik = Instance.new("IKControl")
					ik.Name = tostring(ikSpec.name or "IKControl")
					local ikType = (Enum.IKControlType :: any)[tostring(ikSpec.type or "Position")]
					if ikType then
						ik.Type = ikType
					end
					ik.ChainRoot = rootObj :: any
					ik.EndEffector = effObj :: any
					ik.SmoothTime = tonumber(ikSpec.smoothTime) or 0.05
					ik.Weight = tonumber(ikSpec.weight) or 1
					ik.Enabled = false
					ik.Parent = animParent
				end
			end
		end

		model.Parent = parent
		return { path = getInstancePath(model), name = model.Name, kind = rigSpec.kind }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

local function buildFloatCurveFromKeys(keys: { any }): FloatCurve
	local fc = Instance.new("FloatCurve")
	local fks: { FloatCurveKey } = {}
	for _, k in ipairs(keys or {}) do
		local interp = (Enum.KeyInterpolationMode :: any)[tostring(k.interpolation or "Cubic")] or Enum.KeyInterpolationMode.Cubic
		local key = FloatCurveKey.new(tonumber(k.time) or 0, tonumber(k.value) or 0, interp)
		local lt = tonumber(k.leftTangent)
		if lt then
			key.LeftTangent = lt
		end
		if interp == Enum.KeyInterpolationMode.Cubic then
			local rt = tonumber(k.rightTangent)
			if rt then
				key.RightTangent = rt
			end
		end
		table.insert(fks, key)
	end
	fc:SetKeys(fks)
	return fc
end

handlers.animation_apply = function(params)
	local format = tostring(params.format or "curve")
	local parentPath = tostring(params.parentPath or "ReplicatedStorage/Animations")
	local ok, res = withUndo("Apply Animation", function()
		local parent = ensureParentPath(parentPath)
		if format == "curve" and typeof(params.curveAnimation) == "table" then
			local ca = params.curveAnimation
			local anim = Instance.new("CurveAnimation")
			anim.Name = tostring(ca.name or "CurveAnim")
			anim.Loop = ca.loop == true
			local prio = (Enum.AnimationPriority :: any)[tostring(ca.priority or "Action")]
			if prio then
				anim.Priority = prio
			end
			local foldersByName: { [string]: Folder } = {}
			local createdTracks: { [string]: boolean } = {}
			local function ensureTrackFolder(jointName: string, tr: any)
				if createdTracks[jointName] then
					return
				end
				createdTracks[jointName] = true
				local pName = if typeof(tr.parent) == "string" then tr.parent else nil
				if pName and ca.tracks[pName] and not createdTracks[pName] then
					ensureTrackFolder(pName, ca.tracks[pName])
				end
				local folder = Instance.new("Folder")
				folder.Name = tostring(jointName)
				if tr.position then
					local vc = Instance.new("Vector3Curve")
					vc.Name = "Position"
					for _, axis in ipairs({ "X", "Y", "Z" }) do
						local fc = buildFloatCurveFromKeys(tr.position[axis] or {})
						fc.Name = axis
						fc.Parent = vc
					end
					vc.Parent = folder
				end
				if tr.rotation then
					local rc = Instance.new("EulerRotationCurve")
					rc.Name = "Rotation"
					rc.RotationOrder = Enum.RotationOrder.XYZ
					for _, axis in ipairs({ "X", "Y", "Z" }) do
						local fc = buildFloatCurveFromKeys(tr.rotation[axis] or {})
						fc.Name = axis
						fc.Parent = rc
					end
					rc.Parent = folder
				end
				folder.Parent = if pName and foldersByName[pName] then foldersByName[pName] else anim
				foldersByName[jointName] = folder
			end
			for jointName, tr in pairs(ca.tracks or {}) do
				ensureTrackFolder(tostring(jointName), tr)
			end
			if typeof(ca.markers) == "table" and #ca.markers > 0 then
				local markerCurve = Instance.new("MarkerCurve")
				markerCurve.Name = "Markers"
				for _, mk in ipairs(ca.markers) do
					local rawLabel = if mk.value ~= nil and tostring(mk.value) ~= "" then tostring(mk.value) else tostring(mk.name or "Marker")
					markerCurve:InsertMarkerAtTime(tonumber(mk.time) or 0, string.sub(rawLabel, 1, 64))
				end
				markerCurve.Parent = anim
			end
			anim.Parent = parent
			return { path = getInstancePath(anim), className = anim.ClassName }
		end

		local ksSpec = params.keyframeSequence
		if typeof(ksSpec) ~= "table" then
			error("keyframeSequence or curveAnimation is required")
		end
		local ks = Instance.new("KeyframeSequence")
		ks.Name = tostring(ksSpec.name or "KeyframeAnim")
		ks.Loop = ksSpec.loop == true
		local prio = (Enum.AnimationPriority :: any)[tostring(ksSpec.priority or "Action")]
		if prio then
			ks.Priority = prio
		end
		for _, kf in ipairs(ksSpec.keyframes or {}) do
			local frame = Instance.new("Keyframe")
			frame.Time = tonumber(kf.time) or 0
			for _, mk in ipairs(kf.markers or {}) do
				local marker = Instance.new("KeyframeMarker")
				marker.Name = tostring(mk.name or "Marker")
				marker.Value = tostring(mk.value or "")
				marker.Parent = frame
			end
			for jName, p in pairs(kf.poses or {}) do
				local pose = Instance.new("Pose")
				pose.Name = tostring(jName)
				if typeof(p.cframe12) == "table" then
					pose.CFrame = CFrame.new(table.unpack(p.cframe12))
				end
				pose.Weight = tonumber(p.weight) or 1
				local es = (Enum.PoseEasingStyle :: any)[tostring(p.easingStyle or "Cubic")]
				local ed = (Enum.PoseEasingDirection :: any)[tostring(p.easingDirection or "Out")]
				if es then
					pose.EasingStyle = es
				end
				if ed then
					pose.EasingDirection = ed
				end
				pose.Parent = frame
			end
			frame.Parent = ks
		end
		ks.Parent = parent
		return { path = getInstancePath(ks), className = ks.ClassName }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

local activePreviewTracks: { [string]: AnimationTrack } = {}

handlers.animation_preview = function(params)
	local action = tostring(params.action or "play")
	local rig = resolveInstance(params.rigPath)
	if not rig then
		error("Rig not found: " .. tostring(params.rigPath))
	end
	if action == "stop" then
		local prev = activePreviewTracks[getInstancePath(rig)]
		if prev then
			prev:Stop(0.1)
			activePreviewTracks[getInstancePath(rig)] = nil
		end
		return { stopped = true, rigPath = getInstancePath(rig) }
	end

	local animInst = resolveInstance(params.animationPath)
	if not animInst then
		error("Animation instance not found: " .. tostring(params.animationPath))
	end
	local assetId = ""
	if animInst:IsA("CurveAnimation") or animInst:IsA("KeyframeSequence") then
		local okClip, clipId = pcall(function()
			return AnimationClipProvider:RegisterAnimationClip(animInst)
		end)
		if okClip and typeof(clipId) == "string" and clipId ~= "" then
			assetId = clipId
		elseif animInst:IsA("KeyframeSequence") then
			assetId = KeyframeSequenceProvider:RegisterKeyframeSequence(animInst)
		else
			error("Failed to register AnimationClip: " .. tostring(clipId))
		end
	elseif animInst:IsA("Animation") then
		assetId = animInst.AnimationId
	else
		error("Preview requires a CurveAnimation, KeyframeSequence, or Animation instance (got " .. animInst.ClassName .. ")")
	end

	local container = rig:FindFirstChildOfClass("Humanoid") or rig:FindFirstChildOfClass("AnimationController")
	if not container then
		error("Target rig lacks Humanoid or AnimationController")
	end
	local animator = container:FindFirstChildOfClass("Animator")
	if not animator then
		local created = Instance.new("Animator")
		created.Parent = container
		animator = created
	end

	local animation = Instance.new("Animation")
	animation.AnimationId = assetId
	local track = (animator :: Animator):LoadAnimation(animation)
	track.Looped = params.loop ~= false
	track:Play(tonumber(params.fadeTime) or 0.1, tonumber(params.weight) or 1, tonumber(params.speed) or 1)
	activePreviewTracks[getInstancePath(rig)] = track
	return {
		playing = true,
		rigPath = getInstancePath(rig),
		animationPath = getInstancePath(animInst),
		temporaryAssetId = assetId,
	}
end

handlers.environment_apply = function(params)
	local ok, res = withUndo("Apply Environment", function()
		local applied = {}
		if typeof(params.lighting) == "table" then
			local errs = applyProperties(Lighting, params.lighting)
			applied.lightingErrors = errs
		end
		if typeof(params.effects) == "table" then
			applied.effects = {}
			for _, eff in ipairs(params.effects) do
				local cls = tostring(eff.className or "")
				if cls == "Atmosphere" or cls == "Sky" or cls == "BloomEffect" or cls == "ColorCorrectionEffect" or cls == "DepthOfFieldEffect" or cls == "SunRaysEffect" then
					local name = tostring(eff.name or cls)
					local target = Lighting:FindFirstChild(name)
					if not target or target.ClassName ~= cls then
						local created = Instance.new(cls)
						created.Name = name
						created.Parent = Lighting
						target = created
					end
					if typeof(eff.properties) == "table" then
						applyProperties(target :: Instance, eff.properties)
					end
					table.insert(applied.effects, getInstancePath(target :: Instance))
				end
			end
		end
		if typeof(params.terrainOps) == "table" then
			local terrain = workspace.Terrain
			applied.terrainOps = 0
			for _, op in ipairs(params.terrainOps) do
				local kind = tostring(op.op or "")
				local mat = decodeValue({ Enum = "Material." .. tostring(op.material or "Grass") })
				if kind == "fill_block" then
					local cf = decodeValue({ CFrame = op.cframe or { 0, 0, 0 } })
					local sz = decodeValue({ Vector3 = op.size or { 16, 4, 16 } })
					terrain:FillBlock(cf, sz, mat)
				elseif kind == "fill_ball" then
					local center = decodeValue({ Vector3 = op.center or { 0, 0, 0 } })
					terrain:FillBall(center, tonumber(op.radius) or 8, mat)
				elseif kind == "fill_cylinder" then
					local cf = decodeValue({ CFrame = op.cframe or { 0, 0, 0 } })
					terrain:FillCylinder(cf, tonumber(op.height) or 8, tonumber(op.radius) or 4, mat)
				elseif kind == "fill_wedge" then
					local cf = decodeValue({ CFrame = op.cframe or { 0, 0, 0 } })
					local sz = decodeValue({ Vector3 = op.size or { 16, 8, 16 } })
					terrain:FillWedge(cf, sz, mat)
				elseif kind == "clear" then
					terrain:Clear()
				end
				applied.terrainOps += 1
			end
		end
		return applied
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.physics_constraints = function(params)
	local ok, res = withUndo("Physics & Constraints", function()
		local created = {}
		local groupsConfigured = 0
		for _, g in ipairs(params.collisionGroups or {}) do
			local gName = tostring(g.name or "")
			if gName ~= "" then
				local okReg = pcall(function()
					(workspace :: any):RegisterCollisionGroup(gName)
				end)
				if not okReg then
					pcall(function()
						PhysicsService:RegisterCollisionGroup(gName)
					end)
				end
				groupsConfigured += 1
			end
		end
		for _, pair in ipairs(params.collisionPairs or {}) do
			local a = tostring(pair.groupA or "")
			local b = tostring(pair.groupB or "")
			local collidable = pair.collidable == true
			local okSet = pcall(function()
				(workspace :: any):CollisionGroupSetCollidable(a, b, collidable)
			end)
			if not okSet then
				pcall(function()
					PhysicsService:CollisionGroupSetCollidable(a, b, collidable)
				end)
			end
		end
		for _, spec in ipairs(params.constraints or {}) do
			local cls = tostring(spec.className or "")
			local parent = ensureParentPath(tostring(spec.parentPath or "Workspace"))
			local inst = Instance.new(cls)
			if spec.name then
				inst.Name = tostring(spec.name)
			end
			if typeof(spec.properties) == "table" then
				applyProperties(inst, spec.properties)
			end
			inst.Parent = parent
			table.insert(created, getInstancePath(inst))
		end
		return { created = created, groupsConfigured = groupsConfigured }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.vfx_audio = function(params)
	local items = params.items or {}
	local ok, res = withUndo("Create VFX/Audio", function()
		local created = {}
		for _, spec in ipairs(items) do
			local cls = tostring(spec.className or "ParticleEmitter")
			local parent = ensureParentPath(tostring(spec.parentPath or "Workspace"))
			local inst = Instance.new(cls)
			if spec.name then
				inst.Name = tostring(spec.name)
			end
			if typeof(spec.properties) == "table" then
				applyProperties(inst, spec.properties)
			end
			inst.Parent = parent
			table.insert(created, getInstancePath(inst))
		end
		return { count = #created, created = created }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

local function buildUiNode(node: any): Instance
	local cls = tostring(node.className or "Frame")
	local inst = Instance.new(cls)
	if node.name then
		inst.Name = tostring(node.name)
	end
	if typeof(node.properties) == "table" then
		applyProperties(inst, node.properties)
	end
	for _, child in ipairs(node.children or {}) do
		local cInst = buildUiNode(child)
		cInst.Parent = inst
	end
	return inst
end

handlers.ui_build = function(params)
	local root = params.root
	if typeof(root) ~= "table" then
		error("root UI node table is required")
	end
	local parentPath = tostring(params.parentPath or "StarterGui")
	local ok, res = withUndo("Build UI " .. tostring(root.name or root.className or "ScreenGui"), function()
		local parent = ensureParentPath(parentPath)
		local built = buildUiNode(root)
		built.Parent = parent
		return { path = getInstancePath(built), className = built.ClassName, name = built.Name }
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.asset_apply = function(params)
	local spec = params.assetSpec
	if typeof(spec) ~= "table" or typeof(spec.parts) ~= "table" then
		error("assetSpec table with parts array is required")
	end
	local parentPath = tostring(params.parentPath or "Workspace")
	local assetName = tostring(spec.name or spec.preset or "GeneratedAsset")
	local containerClass = if spec.containerClass == "Tool" then "Tool" else "Model"

	local ok, res = withUndo("Create Asset " .. assetName, function()
		local parent = ensureParentPath(parentPath)
		local container = Instance.new(containerClass)
		container.Name = assetName

		local partsByName: { [string]: BasePart } = {}
		local attachmentsByKey: { [string]: Attachment } = {}
		local minBottomY = math.huge
		local sumX, sumZ, partCount = 0, 0, 0

		for _, p in ipairs(spec.parts) do
			local cls = tostring(p.className or "Part")
			local inst = Instance.new(cls) :: BasePart
			inst.Name = tostring(p.name or "Part")
			if cls == "Part" and p.shape and p.shape ~= "Block" then
				local shapeEnum = (Enum.PartType :: any)[tostring(p.shape)]
				if shapeEnum then
					(inst :: Part).Shape = shapeEnum
				end
			end
			if typeof(p.size) == "table" then
				inst.Size = Vector3.new(p.size[1] or 1, p.size[2] or 1, p.size[3] or 1)
			end
			if typeof(p.cframe12) == "table" and #p.cframe12 == 12 then
				inst.CFrame = CFrame.new(table.unpack(p.cframe12))
			elseif typeof(p.position) == "table" then
				inst.CFrame = CFrame.new(p.position[1] or 0, p.position[2] or 0, p.position[3] or 0)
			end
			if typeof(p.color) == "table" then
				inst.Color = Color3.fromRGB(p.color[1] or 200, p.color[2] or 200, p.color[3] or 200)
			end
			if typeof(p.material) == "string" then
				local mat = (Enum.Material :: any)[p.material]
				if mat then
					inst.Material = mat
				end
			end
			inst.Transparency = tonumber(p.transparency) or 0
			inst.Reflectance = tonumber(p.reflectance) or 0
			inst.CanCollide = p.canCollide ~= false
			inst.Anchored = p.anchored == true
			if typeof(p.attributes) == "table" then
				for ak, av in pairs(p.attributes) do
					inst:SetAttribute(tostring(ak), av)
				end
			end
			inst.Parent = container
			partsByName[inst.Name] = inst
			if typeof(p.tags) == "table" then
				for _, tg in ipairs(p.tags) do
					CollectionService:AddTag(inst, tostring(tg))
				end
			end
			local cf = inst.CFrame
			local sz = inst.Size
			local halfH: number
			if cls == "Part" and p.shape == "Ball" then
				halfH = math.min(sz.X, sz.Y, sz.Z) * 0.5
			elseif cls == "Part" and p.shape == "Cylinder" then
				local ay = math.abs(cf.RightVector.Y)
				halfH = ay * sz.X * 0.5 + math.sqrt(math.max(0, 1 - ay * ay)) * math.min(sz.Y, sz.Z) * 0.5
			else
				halfH = (math.abs(cf.RightVector.Y) * sz.X + math.abs(cf.UpVector.Y) * sz.Y + math.abs(cf.LookVector.Y) * sz.Z) * 0.5
			end
			local bottom = inst.Position.Y - halfH
			if bottom < minBottomY then
				minBottomY = bottom
			end
			sumX += inst.Position.X
			sumZ += inst.Position.Z
			partCount += 1
		end

		if containerClass == "Model" and spec.primaryPart and partsByName[spec.primaryPart] then
			(container :: Model).PrimaryPart = partsByName[spec.primaryPart]
		end

		if params.useCameraFocus and workspace.CurrentCamera and partCount > 0 and containerClass == "Model" then
			local cam = workspace.CurrentCamera
			local targetPos = cam.CFrame.Position + (cam.CFrame.LookVector * 14)
			local cx = sumX / partCount
			local cz = sumZ / partCount
			local shift = Vector3.new(targetPos.X - cx, targetPos.Y - (if minBottomY < math.huge then minBottomY else 0), targetPos.Z - cz)
			for _, bp in pairs(partsByName) do
				bp.CFrame = bp.CFrame + shift
			end
		end

		for _, att in ipairs(spec.attachments or {}) do
			local pInst = partsByName[tostring(att.parent or "")]
			if pInst then
				local a = Instance.new("Attachment")
				a.Name = tostring(att.name or "Attachment")
				if typeof(att.position) == "table" then
					a.Position = Vector3.new(att.position[1] or 0, att.position[2] or 0, att.position[3] or 0)
				end
				a.Parent = pInst
				attachmentsByKey[tostring(att.parent) .. "." .. a.Name] = a
			end
		end

		for _, w in ipairs(spec.welds or {}) do
			local p0 = partsByName[tostring(w.part0 or "")]
			local p1 = partsByName[tostring(w.part1 or "")]
			if p0 and p1 then
				local wc = Instance.new("WeldConstraint")
				wc.Name = tostring(w.name or "Weld")
				wc.Part0 = p0
				wc.Part1 = p1
				wc.Parent = p0
			end
		end

		for _, j in ipairs(spec.joints or {}) do
			local p0 = partsByName[tostring(j.part0 or "")]
			local a0 = attachmentsByKey[tostring(j.part0) .. "." .. tostring(j.attachment0)]
			local a1 = attachmentsByKey[tostring(j.part1) .. "." .. tostring(j.attachment1)]
			if p0 and a0 and a1 then
				local hc = Instance.new("HingeConstraint")
				hc.Name = tostring(j.name or "Hinge")
				hc.Attachment0 = a0
				hc.Attachment1 = a1
				hc.ActuatorType = Enum.ActuatorType.Motor
				hc.Parent = p0
			end
		end

		for _, eff in ipairs(spec.effects or {}) do
			local pInst = partsByName[tostring(eff.parent or "")]
			if pInst then
				local eInst = Instance.new(tostring(eff.className or "PointLight"))
				eInst.Name = tostring(eff.name or eff.className or "Effect")
				if typeof(eff.properties) == "table" then
					for pk, pv in pairs(eff.properties) do
						if pk == "Attachment0Ref" then
							(eInst :: any).Attachment0 = attachmentsByKey[tostring(eff.parent) .. "." .. tostring(pv)]
						elseif pk == "Attachment1Ref" then
							(eInst :: any).Attachment1 = attachmentsByKey[tostring(eff.parent) .. "." .. tostring(pv)]
						elseif typeof(pv) == "table" and #pv == 2 and pk ~= "Color" then
							pcall(function()
								(eInst :: any)[pk] = NumberRange.new(pv[1], pv[2])
							end)
						elseif typeof(pv) == "table" and #pv == 3 then
							pcall(function()
								(eInst :: any)[pk] = Color3.fromRGB(pv[1], pv[2], pv[3])
							end)
						else
							pcall(function()
								(eInst :: any)[pk] = pv
							end)
						end
					end
				end
				eInst.Parent = pInst
			end
		end

		container.Parent = parent
		pcall(function()
			Selection:Set({ container })
		end)
		return {
			path = getInstancePath(container),
			name = container.Name,
			className = container.ClassName,
			partCount = partCount,
		}
	end)
	if not ok then
		error(tostring(res))
	end
	return res
end

handlers.ping = function()
	return {
		ok = true,
		placeId = game.PlaceId,
		gameId = game.GameId,
		placeName = game.Name,
		pluginVersion = PLUGIN_VERSION,
	}
end

-- Polling loop
local running = false
local loopToken = 0
local connectionState = "disconnected" -- disconnected | connecting | connected | retrying

local function postJson(endpoint: string, payload: any)
	return HttpService:RequestAsync({
		Url = baseUrl() .. endpoint,
		Method = "POST",
		Headers = { ["Content-Type"] = "application/json" },
		Body = HttpService:JSONEncode(payload),
	})
end

local function updateConnectionBadge()
	local selCount = #Selection:Get()
	local statusTag = "OFF"
	if connectionState == "connected" then
		statusTag = "ON"
	elseif connectionState == "connecting" or connectionState == "retrying" then
		statusTag = "WAIT"
	end
	telemetryLabel.Text = "[" .. statusTag .. "] " .. game.Name .. " | Sel:" .. tostring(selCount)
end

local function pollLoop(myToken: number)
	local didAnnounceConnect = false
	local retryDelay = 0.5

	local okConn = pcall(function()
		postJson("/connect", {
			placeId = game.PlaceId,
			gameId = game.GameId,
			placeName = game.Name,
			pluginVersion = PLUGIN_VERSION,
		})
	end)

	if not running or loopToken ~= myToken then
		return
	end

	if okConn then
		didAnnounceConnect = true
		connectionState = "connected"
		setStatus("Status: Connected (:" .. tostring(getPort()) .. ")", Color3.fromRGB(90, 225, 130))
		setLog("Live bridge active. Ready for MCP commands.")
	else
		connectionState = "retrying"
		setStatus("Status: Waiting for MCP server...", Color3.fromRGB(255, 200, 80))
		setLog("Start the MCP server (node index.js) on port " .. tostring(getPort()) .. ".")
	end
	updateConnectionBadge()

	while running and loopToken == myToken do
		local url = baseUrl()
			.. "/poll?timeout=15000&placeId="
			.. tostring(game.PlaceId)
			.. "&placeName="
			.. HttpService:UrlEncode(game.Name)
			.. "&pluginVersion="
			.. PLUGIN_VERSION

		local okReq, resp = pcall(function()
			return HttpService:RequestAsync({ Url = url, Method = "GET" })
		end)

		if not running or loopToken ~= myToken then
			break
		end

		if okReq and resp.Success then
			retryDelay = 0.5
			if connectionState ~= "connected" then
				connectionState = "connected"
				updateConnectionBadge()
			end
			setStatus("Status: Connected (:" .. tostring(getPort()) .. ")", Color3.fromRGB(90, 225, 130))
			if not didAnnounceConnect then
				local okAnn = pcall(function()
					postJson("/connect", {
						placeId = game.PlaceId,
						gameId = game.GameId,
						placeName = game.Name,
						pluginVersion = PLUGIN_VERSION,
					})
				end)
				if okAnn then
					didAnnounceConnect = true
				end
			end
			local okDec, body = pcall(function()
				return HttpService:JSONDecode(resp.Body)
			end)
			if okDec and body and body.replaced == true then
				task.wait(1.0)
			elseif okDec and body and body.disconnected == true then
				if not running then
					break
				end
			elseif okDec and body and body.command then
				local cmd = body.command
				setLog("Running: " .. tostring(cmd.action))
				local handler = handlers[cmd.action]
				local okExec, dataOrErr
				if not handler then
					okExec = false
					dataOrErr = "Unsupported plugin action: " .. tostring(cmd.action)
				else
					okExec, dataOrErr = pcall(handler, cmd.params or {})
				end
				pcall(function()
					postJson("/result", {
						id = cmd.id,
						ok = okExec,
						data = if okExec then dataOrErr else nil,
						error = if not okExec then tostring(dataOrErr) else nil,
					})
				end)
				setLog((if okExec then "OK: " else "ERR: ") .. tostring(cmd.action))
			end
		else
			connectionState = "retrying"
			updateConnectionBadge()
			setStatus("Status: Retrying (:" .. tostring(getPort()) .. ")", Color3.fromRGB(255, 180, 75))
			setLog("Waiting for local MCP server... (" .. tostring(if okReq then resp.StatusCode else resp) .. ")")
			task.wait(retryDelay)
			retryDelay = math.min(2.0, retryDelay * 1.5)
		end
	end
end

local function setConnected(enable: boolean)
	running = enable
	loopToken += 1
	toggleButton:SetActive(enable)
	if enable then
		plugin:SetSetting("McpBridgePort", getPort())
		connectionState = "connecting"
		actionButton.Text = "Disconnect"
		actionButton.BackgroundColor3 = Color3.fromRGB(200, 65, 65)
		updateConnectionBadge()
		local token = loopToken
		task.spawn(function()
			pollLoop(token)
		end)
	else
		connectionState = "disconnected"
		actionButton.Text = "Connect"
		actionButton.BackgroundColor3 = Color3.fromRGB(46, 160, 67)
		setStatus("Status: Disconnected", Color3.fromRGB(235, 240, 248))
		setLog("Disconnected. Click Connect or Refresh when ready.")
		updateConnectionBadge()
		task.spawn(function()
			pcall(function()
				postJson("/disconnect", { placeId = game.PlaceId })
			end)
		end)
	end
end

local function reconnectBridge()
	plugin:SetSetting("McpBridgePort", getPort())
	running = true
	loopToken += 1
	connectionState = "connecting"
	toggleButton:SetActive(true)
	actionButton.Text = "Disconnect"
	actionButton.BackgroundColor3 = Color3.fromRGB(200, 65, 65)
	setStatus("Status: Reconnecting (:" .. tostring(getPort()) .. ")", Color3.fromRGB(255, 200, 80))
	setLog("Refreshing bridge connection...")
	updateConnectionBadge()
	local token = loopToken
	task.spawn(function()
		pollLoop(token)
	end)
end

toggleButton.Click:Connect(function()
	widget.Enabled = not widget.Enabled
	if widget.Enabled and not running then
		setConnected(true)
	end
end)

promptButton.Click:Connect(function()
	promptWidget.Enabled = not promptWidget.Enabled
	promptButton:SetActive(promptWidget.Enabled)
	if promptWidget.Enabled and not running then
		setConnected(true)
	end
end)

local promptEnabledConn: RBXScriptConnection? = nil
pcall(function()
	promptEnabledConn = promptWidget:GetPropertyChangedSignal("Enabled"):Connect(function()
		promptButton:SetActive(promptWidget.Enabled)
	end)
end)

local function collectStudioPromptContext(): any
	local ctx: any = {
		placeId = game.PlaceId,
		placeName = game.Name,
		selection = {},
		errors = {},
	}
	if not includePromptContext then
		return ctx
	end
	local selected = Selection:Get()
	for i = 1, math.min(#selected, 10) do
		local inst = selected[i]
		local entry: any = {
			name = inst.Name,
			className = inst.ClassName,
			path = getInstancePath(inst),
		}
		if inst:IsA("LuaSourceContainer") then
			local src = (inst :: any).Source or ""
			entry.source = string.sub(src, 1, 4000)
		elseif inst:IsA("Model") then
			local pCount = 0
			local jCount = 0
			for _, desc in ipairs(inst:GetDescendants()) do
				if desc:IsA("BasePart") then
					pCount += 1
				elseif desc:IsA("Motor6D") or desc:IsA("Bone") then
					jCount += 1
				end
			end
			entry.partCount = pCount
			entry.jointCount = jCount
		end
		table.insert(ctx.selection, entry)
	end
	for i = #consoleLogs, 1, -1 do
		local log = consoleLogs[i]
		if log.level == "error" or log.level == "warning" then
			table.insert(ctx.errors, 1, { level = log.level, message = log.message })
			if #ctx.errors >= 15 then
				break
			end
		end
	end
	return ctx
end

local function updateTelemetryBar()
	local errCount = 0
	for _, entry in ipairs(consoleLogs) do
		if entry.level == "error" then
			errCount += 1
		end
	end
	updateConnectionBadge()
	errBadgeBtn.Text = "Err:" .. tostring(errCount)
	errBadgeBtn.BackgroundColor3 = if errCount > 0 then Color3.fromRGB(185, 58, 58) else Color3.fromRGB(52, 58, 72)
	studioInfoLabel.Text = "Desktop GUI URL:\n" .. baseUrl() .. "/ui"
end

local selChangedConn: RBXScriptConnection? = nil
pcall(function()
	selChangedConn = Selection.SelectionChanged:Connect(updateTelemetryBar)
end)

local function renderModifiedChips(paths: { any }?)
	for _, ch in ipairs(modPathsFrame:GetChildren()) do
		if ch:IsA("TextButton") then
			ch:Destroy()
		end
	end
	if typeof(paths) ~= "table" then
		return
	end
	for _, rawPath in ipairs(paths) do
		local pStr = tostring(rawPath)
		local chip = Instance.new("TextButton")
		chip.Size = UDim2.new(0, math.max(90, #pStr * 6 + 14), 1, 0)
		chip.BackgroundColor3 = Color3.fromRGB(22, 86, 134)
		chip.BorderSizePixel = 0
		chip.Font = Enum.Font.Code
		chip.TextSize = 10
		chip.TextColor3 = Color3.fromRGB(220, 242, 255)
		chip.Text = pStr
		chip.Parent = modPathsFrame
		chip.Activated:Connect(function()
			local target = resolveInstance(pStr)
			if target then
				Selection:Set({ target })
				promptStatusLabel.Text = "Selected: " .. pStr
			end
		end)
	end
end

local function monitorPromptJob(jobId: string, myToken: number)
	while promptToken == myToken do
		local okReq, resp = pcall(function()
			return HttpService:RequestAsync({
				Url = baseUrl() .. "/prompt/status?id=" .. HttpService:UrlEncode(jobId),
				Method = "GET",
			})
		end)
		if promptToken ~= myToken then
			break
		end
		if okReq and resp.Success then
			local okDec, body = pcall(function()
				return HttpService:JSONDecode(resp.Body)
			end)
			if okDec and body and body.ok and body.job then
				local job = body.job
				local secs = math.floor((tonumber(job.durationMs) or 0) / 1000)
				promptStatusLabel.Text = "[" .. tostring(job.agent) .. "] " .. tostring(job.status) .. " (" .. tostring(secs) .. "s)"
				local lines = {}
				if typeof(job.logs) == "table" then
					for _, ln in ipairs(job.logs) do
						table.insert(lines, tostring(ln))
					end
				end
				if typeof(job.reply) == "string" and job.reply ~= "" then
					table.insert(lines, "---")
					table.insert(lines, job.reply)
				end
				outText.Text = if #lines > 0 then table.concat(lines, "\n") else "Running..."
				renderModifiedChips(job.modifiedPaths)
				if job.status == "completed" or job.status == "failed" or job.status == "cancelled" then
					activePromptJobId = nil
					break
				end
			end
		end
		task.wait(0.8)
	end
end

local function refreshStudioHistory()
	for _, ch in ipairs(historyScroll:GetChildren()) do
		if ch:IsA("TextButton") then
			ch:Destroy()
		end
	end
	task.spawn(function()
		local okReq, resp = pcall(function()
			return HttpService:RequestAsync({ Url = baseUrl() .. "/prompt/history?limit=12", Method = "GET" })
		end)
		if not okReq or not resp.Success then
			return
		end
		local okDec, body = pcall(function()
			return HttpService:JSONDecode(resp.Body)
		end)
		if not okDec or not body or not body.ok or typeof(body.jobs) ~= "table" then
			return
		end
		for _, job in ipairs(body.jobs) do
			local btn = Instance.new("TextButton")
			btn.Size = UDim2.new(1, -6, 0, 40)
			btn.BorderSizePixel = 0
			btn.Font = Enum.Font.Code
			btn.TextSize = 10
			btn.TextWrapped = true
			btn.TextXAlignment = Enum.TextXAlignment.Left
			btn.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(44, 50, 62))
			btn.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(220, 230, 244))
			btn.Text = "[" .. tostring(job.agent) .. ":" .. tostring(job.status) .. "] " .. string.sub(tostring(job.prompt or ""), 1, 70)
			btn.Parent = historyScroll
			btn.Activated:Connect(function()
				promptBox.Text = tostring(job.prompt or "")
				if typeof(job.reply) == "string" and job.reply ~= "" then
					outText.Text = job.reply
				end
				renderModifiedChips(job.modifiedPaths)
				switchStudioTab("Prompt")
			end)
		end
	end)
end

local function submitStudioPrompt()
	local text = promptBox.Text
	if string.gsub(text, "%s+", "") == "" then
		promptStatusLabel.Text = "Enter a prompt first."
		return
	end
	if not running then
		setConnected(true)
	end
	promptToken += 1
	local myToken = promptToken
	local selectedAgent = AGENT_CYCLE[agentCycleIdx]
	promptStatusLabel.Text = "Submitting to " .. selectedAgent .. "..."
	outText.Text = "Dispatching prompt with context..."

	task.spawn(function()
		local payload = {
			prompt = text,
			agent = selectedAgent,
			context = collectStudioPromptContext(),
		}
		local okReq, resp = pcall(function()
			return postJson("/prompt", payload)
		end)
		if promptToken ~= myToken then
			return
		end
		if not okReq then
			promptStatusLabel.Text = "Bridge unreachable."
			outText.Text = "Could not reach http://127.0.0.1:" .. tostring(getPort()) .. "/prompt\nStart bridge with: npm run bridge\nError: " .. tostring(resp)
			return
		end
		local okDec, body = pcall(function()
			return HttpService:JSONDecode(resp.Body)
		end)
		if not okDec or not body or not body.ok or not body.job then
			promptStatusLabel.Text = "Rejected (" .. tostring(resp.StatusCode) .. ")"
			outText.Text = tostring(if okDec and body and body.error then body.error else resp.Body)
			return
		end
		local jobId = tostring(body.job.id)
		activePromptJobId = jobId
		promptStatusLabel.Text = "[" .. tostring(body.job.agent) .. "] " .. tostring(body.job.status)
		monitorPromptJob(jobId, myToken)
	end)
end

agentBtn.Activated:Connect(function()
	agentCycleIdx = (agentCycleIdx % #AGENT_CYCLE) + 1
	local chosen = AGENT_CYCLE[agentCycleIdx]
	plugin:SetSetting("McpPromptAgent", chosen)
	agentBtn.Text = "Agent: " .. chosen
end)

refreshAgentsBtn.Activated:Connect(function()
	promptStatusLabel.Text = "Checking installed CLIs..."
	task.spawn(function()
		local okReq, resp = pcall(function()
			return HttpService:RequestAsync({ Url = baseUrl() .. "/agents", Method = "GET" })
		end)
		if not okReq or not resp.Success then
			promptStatusLabel.Text = "Bridge offline."
			return
		end
		local okDec, body = pcall(function()
			return HttpService:JSONDecode(resp.Body)
		end)
		if okDec and body and body.ok and typeof(body.agents) == "table" then
			local found = {}
			for _, a in ipairs(body.agents) do
				if a.available then
					table.insert(found, tostring(a.id))
				end
			end
			promptStatusLabel.Text = "Default: " .. tostring(body.recommendedDefault)
			outText.Text = "Available agents:\n- " .. table.concat(found, "\n- ")
		end
	end)
end)

ctxBtn.Activated:Connect(function()
	includePromptContext = not includePromptContext
	ctxBtn.Text = (if includePromptContext then " [x] " else " [ ] ") .. "Context: Selection + Script + Console Errors"
end)

runPromptBtn.Activated:Connect(submitStudioPrompt)

cancelPromptBtn.Activated:Connect(function()
	promptToken += 1
	local jid = activePromptJobId
	activePromptJobId = nil
	if not jid then
		promptStatusLabel.Text = "No active prompt job."
		return
	end
	promptStatusLabel.Text = "Cancelling..."
	task.spawn(function()
		pcall(function()
			postJson("/prompt/cancel", { id = jid })
		end)
		promptStatusLabel.Text = "Cancelled."
	end)
end)

clearPromptBtn.Activated:Connect(function()
	promptBox.Text = ""
	outText.Text = "Cleared."
	renderModifiedChips(nil)
	promptStatusLabel.Text = "Ready."
end)

errBadgeBtn.Activated:Connect(function()
	local errs = {}
	for i = #consoleLogs, 1, -1 do
		if consoleLogs[i].level == "error" then
			table.insert(errs, 1, consoleLogs[i].message)
			if #errs >= 5 then
				break
			end
		end
	end
	if #errs > 0 then
		promptBox.Text = "다음 Studio 콘솔 오류를 수정하고 검증해줘:\n" .. table.concat(errs, "\n")
	else
		promptBox.Text = "최근 Studio 콘솔 오류와 선택된 스크립트를 점검해줘"
	end
	switchStudioTab("Prompt")
end)

verifySelBtn.Activated:Connect(function()
	local sel = Selection:Get()
	local scriptInst: Instance? = nil
	for _, s in ipairs(sel) do
		if s:IsA("LuaSourceContainer") then
			scriptInst = s
			break
		end
	end
	if not scriptInst then
		promptStatusLabel.Text = "Select a Script first."
		return
	end
	promptStatusLabel.Text = "Verifying " .. scriptInst.Name .. "..."
	task.spawn(function()
		local okReq, resp = pcall(function()
			return postJson("/verify/luau", {
				source = (scriptInst :: any).Source,
				scriptType = scriptInst.ClassName,
			})
		end)
		if not okReq or not resp.Success then
			promptStatusLabel.Text = "Verify bridge error."
			return
		end
		local okDec, body = pcall(function()
			return HttpService:JSONDecode(resp.Body)
		end)
		if okDec and body then
			promptStatusLabel.Text = tostring(body.status) .. " (" .. tostring(body.verificationTier) .. ")"
			outText.Text = "Script: " .. getInstancePath(scriptInst :: Instance)
				.. "\nPassed: " .. tostring(body.passedCount) .. " | Failed: " .. tostring(body.failedCount)
				.. "\nDigest: " .. string.sub(tostring(body.digestSha256 or ""), 1, 16)
		end
	end)
end)

assetPresetBtn.Activated:Connect(function()
	assetPresetIdx = (assetPresetIdx % #ASSET_PRESETS_CYCLE) + 1
	assetPresetBtn.Text = "Preset: " .. ASSET_PRESETS_CYCLE[assetPresetIdx] .. " (click to cycle)"
end)

assetStyleBtn.Activated:Connect(function()
	assetStyleIdx = (assetStyleIdx % #ASSET_STYLES_CYCLE) + 1
	assetStyleBtn.Text = "Style: " .. ASSET_STYLES_CYCLE[assetStyleIdx]
end)

spawnAssetBtn.Activated:Connect(function()
	if not running then
		setConnected(true)
	end
	local preset = ASSET_PRESETS_CYCLE[assetPresetIdx]
	local style = ASSET_STYLES_CYCLE[assetStyleIdx]
	local scale = tonumber(assetScaleBox.Text) or 1
	local nameVal = if string.gsub(assetNameBox.Text, "%s+", "") ~= "" then assetNameBox.Text else nil
	assetStatusLabel.Text = "Generating " .. preset .. " (" .. style .. ")..."
	task.spawn(function()
		local okReq, resp = pcall(function()
			return postJson("/asset/generate", {
				engine = "roblox",
				preset = preset,
				style = style,
				name = nameVal,
				scale = scale,
				applyToStudio = true,
				saveToWorkspace = true,
				useCameraFocus = true,
			})
		end)
		if not okReq or not resp.Success then
			assetStatusLabel.Text = "Asset bridge error. Start bridge with: npm run gui"
			return
		end
		local okDec, body = pcall(function()
			return HttpService:JSONDecode(resp.Body)
		end)
		if okDec and body and body.ok then
			assetStatusLabel.Text = "Spawned " .. tostring(body.assetSpec and body.assetSpec.name)
				.. " | " .. tostring(body.certificate and body.certificate.status)
		else
			assetStatusLabel.Text = "Failed: " .. tostring(okDec and body and body.error or resp.Body)
		end
	end)
end)

buildBlenderBtn.Activated:Connect(function()
	local desc = if string.gsub(blenderAssetBox.Text, "%s+", "") ~= "" then blenderAssetBox.Text else ASSET_PRESETS_CYCLE[assetPresetIdx]
	local nameVal = if string.gsub(assetNameBox.Text, "%s+", "") ~= "" then assetNameBox.Text else "hero_asset"
	assetStatusLabel.Text = "Dispatching Blender 3D brief..."
	task.spawn(function()
		local okReq, resp = pcall(function()
			return postJson("/asset/generate", {
				engine = "blender",
				name = nameVal,
				description = desc,
				style = ASSET_STYLES_CYCLE[assetStyleIdx],
				format = "glb",
				agent = AGENT_CYCLE[agentCycleIdx],
			})
		end)
		if okReq and resp.Success then
			local okDec, body = pcall(function()
				return HttpService:JSONDecode(resp.Body)
			end)
			if okDec and body and body.ok and body.job then
				promptToken += 1
				local myToken = promptToken
				activePromptJobId = tostring(body.job.id)
				assetStatusLabel.Text = "Blender job queued: " .. activePromptJobId
				switchStudioTab("Prompt")
				monitorPromptJob(activePromptJobId :: string, myToken)
			end
		else
			assetStatusLabel.Text = "Blender dispatch failed."
		end
	end)
end)

local STUDIO_QUICK_ACTIONS = {
	{ label = "R15 Ragdoll+IK", fn = function() promptBox.Text = "R15 리깅(ragdoll=true, ik=true)과 idle/walk/combo_3hit 애니메이션을 Studio에 적용해줘"; switchStudioTab("Prompt") end },
	{ label = "Mecha Rig", fn = function() promptBox.Text = "mecha 리깅(ragdoll=true, ik=true)을 생성해서 Studio에 적용해줘"; switchStudioTab("Prompt") end },
	{ label = "Dragon Rig", fn = function() promptBox.Text = "winged_creature 드래곤 리깅을 생성해서 Studio에 적용해줘"; switchStudioTab("Prompt") end },
	{ label = "Sunset Light", fn = function() promptBox.Text = "노을 분위기 ClockTime=17.8, Atmosphere, BloomEffect, SunRaysEffect를 Lighting에 적용해줘"; switchStudioTab("Prompt") end },
	{ label = "Playtest", fn = function() task.spawn(function() pcall(handlers.playtest, { action = "start_play" }) end) end },
	{ label = "Stop Play", fn = function() task.spawn(function() pcall(handlers.playtest, { action = "stop" }) end) end },
	{ label = "Launch Blender", fn = function() task.spawn(function() pcall(function() postJson("/blender/launch", {}) end) end) end },
	{ label = "Show GUI URL", fn = function() studioInfoLabel.Text = "Open Desktop GUI:\n" .. baseUrl() .. "/ui" end },
}

for idx, qa in ipairs(STUDIO_QUICK_ACTIONS) do
	local qb = Instance.new("TextButton")
	qb.LayoutOrder = idx
	qb.BorderSizePixel = 0
	qb.Font = Enum.Font.GothamBold
	qb.TextSize = 11
	qb.Text = qa.label
	qb.Parent = studioPane
	bindTheme(function()
		qb.BackgroundColor3 = themeColor(Enum.StudioStyleGuideColor.Button, Color3.fromRGB(48, 56, 72))
		qb.TextColor3 = themeColor(Enum.StudioStyleGuideColor.MainText, Color3.fromRGB(230, 238, 250))
	end)
	qb.Activated:Connect(qa.fn)
end

historyRefreshBtn.Activated:Connect(refreshStudioHistory)

actionButton.Activated:Connect(function()
	setConnected(not running)
	updateTelemetryBar()
end)

refreshConnBtn.Activated:Connect(function()
	reconnectBridge()
	updateTelemetryBar()
end)

syncBtn.Activated:Connect(function()
	reconnectBridge()
	refreshStudioHistory()
	task.spawn(function()
		local okReq, resp = pcall(function()
			return HttpService:RequestAsync({ Url = baseUrl() .. "/agents", Method = "GET" })
		end)
		if okReq and resp.Success then
			local okDec, body = pcall(function()
				return HttpService:JSONDecode(resp.Body)
			end)
			if okDec and body and body.ok then
				promptStatusLabel.Text = "Synced | Default: " .. tostring(body.recommendedDefault)
			end
		end
	end)
	updateTelemetryBar()
end)

updateTelemetryBar()
if plugin:GetSetting("McpAutoConnect") ~= false then
	task.defer(function()
		if not running then
			setConnected(true)
			updateTelemetryBar()
		end
	end)
end

plugin.Unloading:Connect(function()
	running = false
	loopToken += 1
	promptToken += 1
	pcall(function()
		postJson("/disconnect", { placeId = game.PlaceId })
	end)
	if logConn then
		logConn:Disconnect()
	end
	if themeChangedConn then
		themeChangedConn:Disconnect()
	end
	if selChangedConn then
		selChangedConn:Disconnect()
	end
	if promptEnabledConn then
		promptEnabledConn:Disconnect()
	end
end)
