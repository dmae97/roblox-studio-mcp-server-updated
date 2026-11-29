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

local PLUGIN_VERSION = "2.1.0"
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

local actionButton = Instance.new("TextButton")
actionButton.LayoutOrder = 3
actionButton.Size = UDim2.new(1, 0, 0, 32)
actionButton.BackgroundColor3 = Color3.fromRGB(46, 160, 67)
actionButton.BorderSizePixel = 0
actionButton.Font = Enum.Font.GothamBold
actionButton.TextSize = 13
actionButton.TextColor3 = Color3.fromRGB(255, 255, 255)
actionButton.Text = "Connect to MCP Bridge"
actionButton.Parent = rootFrame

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

-- Instance path helpers
local function splitPath(pathStr: string): { string }
	local parts = {}
	for seg in string.gmatch(pathStr, "[^/%.]+") do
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

-- Property deserialization for Vector3, Color3, UDim2, CFrame, Enum, BrickColor
local function decodeValue(val: any): any
	if typeof(val) ~= "table" then
		return val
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
	if val.CFrame and typeof(val.CFrame) == "table" then
		return CFrame.new(table.unpack(val.CFrame))
	end
	if typeof(val.BrickColor) == "string" then
		return BrickColor.new(val.BrickColor)
	end
	if typeof(val.Enum) == "string" then
		local parts = splitPath(val.Enum)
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

local function withUndo(label: string, fn: () -> any): (boolean, any)
	local recordingId: string? = nil
	pcall(function()
		recordingId = ChangeHistoryService:TryBeginRecording("RobloxMCP_" .. label, label)
	end)
	local ok, result = pcall(fn)
	pcall(function()
		if recordingId then
			ChangeHistoryService:FinishRecording(
				recordingId,
				if ok then Enum.FinishRecordingOperation.Commit else Enum.FinishRecordingOperation.Cancel
			)
		elseif ok then
			ChangeHistoryService:SetWaypoint(label)
		end
	end)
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

handlers.write_script = function(params)
	local pathStr = tostring(params.path or "")
	local source = tostring(params.source or "")
	local scriptType = tostring(params.scriptType or "Script")
	local segments = splitPath(pathStr)
	if #segments < 2 then
		error("path must include parent and script name, e.g. ServerScriptService/MyScript")
	end
	local scriptName = table.remove(segments, #segments) :: string
	local parentPath = table.concat(segments, "/")

	local ok, res = withUndo("Write Script " .. scriptName, function()
		local existing = resolveInstance(pathStr)
		local targetScript: Instance
		if existing and existing:IsA("LuaSourceContainer") then
			targetScript = existing
		else
			local parent = ensureParentPath(parentPath)
			local created = Instance.new(scriptType)
			created.Name = scriptName
			created.Parent = parent
			targetScript = created
		end
		(targetScript :: any).Source = source
		if typeof(params.disabled) == "boolean" and targetScript:IsA("BaseScript") then
			targetScript.Disabled = params.disabled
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
		if okMatch and srcNeedle then
			if desc:IsA("LuaSourceContainer") then
				local src = string.lower((desc :: any).Source or "")
				if not string.find(src, srcNeedle, 1, true) then
					okMatch = false
				end
			else
				okMatch = false
			end
		end
		if okMatch then
			table.insert(results, {
				name = desc.Name,
				className = desc.ClassName,
				path = getInstancePath(desc),
			})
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
		return { Color3 = { math.round(val.R * 255), math.round(val.G * 255), math.round(val.B * 255) } }
	elseif t == "UDim2" then
		return { UDim2 = { val.X.Scale, val.X.Offset, val.Y.Scale, val.Y.Offset } }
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
		if okLoad and container then
			local first = container:GetChildren()[1]
			rootInst = first or container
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

-- Polling loop
local running = false
local loopToken = 0

local function postJson(endpoint: string, payload: any)
	return HttpService:RequestAsync({
		Url = baseUrl() .. endpoint,
		Method = "POST",
		Headers = { ["Content-Type"] = "application/json" },
		Body = HttpService:JSONEncode(payload),
	})
end

local function pollLoop(myToken: number)
	local okConn = pcall(function()
		postJson("/connect", {
			placeId = game.PlaceId,
			gameId = game.GameId,
			placeName = game.Name,
			pluginVersion = PLUGIN_VERSION,
		})
	end)

	if okConn then
		setStatus("Status: Connected (:" .. tostring(getPort()) .. ")", Color3.fromRGB(90, 225, 130))
		setLog("Live bridge active. Ready for MCP commands.")
	else
		setStatus("Status: Waiting for MCP server...", Color3.fromRGB(255, 200, 80))
		setLog("Start the MCP server (node index.js) on port " .. tostring(getPort()) .. ".")
	end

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
			setStatus("Status: Connected (:" .. tostring(getPort()) .. ")", Color3.fromRGB(90, 225, 130))
			local okDec, body = pcall(function()
				return HttpService:JSONDecode(resp.Body)
			end)
			if okDec and body and body.command then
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
			setStatus("Status: Retrying (:" .. tostring(getPort()) .. ")", Color3.fromRGB(255, 180, 75))
			setLog("Waiting for local MCP server... (" .. tostring(if okReq then resp.StatusCode else resp) .. ")")
			task.wait(2)
		end
	end
end

local function setConnected(enable: boolean)
	running = enable
	loopToken += 1
	toggleButton:SetActive(enable)
	if enable then
		plugin:SetSetting("McpBridgePort", getPort())
		actionButton.Text = "Disconnect"
		actionButton.BackgroundColor3 = Color3.fromRGB(200, 65, 65)
		local token = loopToken
		task.spawn(function()
			pollLoop(token)
		end)
	else
		actionButton.Text = "Connect to MCP Bridge"
		actionButton.BackgroundColor3 = Color3.fromRGB(46, 160, 67)
		setStatus("Status: Disconnected", Color3.fromRGB(235, 240, 248))
		setLog("Disconnected. Click Connect when ready.")
	end
end

toggleButton.Click:Connect(function()
	widget.Enabled = not widget.Enabled
	if widget.Enabled and not running then
		setConnected(true)
	end
end)

actionButton.Click:Connect(function()
	setConnected(not running)
end)

plugin.Unloading:Connect(function()
	running = false
	loopToken += 1
	if logConn then
		logConn:Disconnect()
	end
end)
