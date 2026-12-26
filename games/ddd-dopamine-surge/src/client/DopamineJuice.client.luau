--!strict
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")
local UserInputService = game:GetService("UserInputService")
local SoundService = game:GetService("SoundService")
local CollectionService = game:GetService("CollectionService")

local player = Players.LocalPlayer
local camera = workspace.CurrentCamera

local remotes = ReplicatedStorage:WaitForChild("DDDRemotes")
local requestCollect = remotes:WaitForChild("RequestCollect") :: RemoteEvent
local requestDash = remotes:WaitForChild("RequestDash") :: RemoteEvent
local requestRebirth = remotes:WaitForChild("RequestRebirth") :: RemoteEvent
local stateSync = remotes:WaitForChild("StateSync") :: RemoteEvent
local juiceEvent = remotes:WaitForChild("JuiceEvent") :: RemoteEvent

local PENTATONIC = { 1.0, 1.122, 1.26, 1.498, 1.682, 2.0, 2.245, 2.52 }

local ui = Instance.new("ScreenGui")
ui.Name = "DopamineSurgeHUD"
ui.ResetOnSpawn = false
ui.IgnoreGuiInset = true

local topCard = Instance.new("Frame")
topCard.Name = "TopCard"
topCard.Size = UDim2.new(0, 320, 0, 118)
topCard.Position = UDim2.new(0, 20, 0, 20)
topCard.BackgroundColor3 = Color3.fromRGB(16, 20, 34)
topCard.BackgroundTransparency = 0.16
topCard.BorderSizePixel = 0
topCard.Parent = ui

local cardCorner = Instance.new("UICorner")
cardCorner.CornerRadius = UDim.new(0, 14)
cardCorner.Parent = topCard

local cardStroke = Instance.new("UIStroke")
cardStroke.Color = Color3.fromRGB(0, 229, 255)
cardStroke.Thickness = 2
cardStroke.Parent = topCard

local coinsLabel = Instance.new("TextLabel")
coinsLabel.Name = "CoinsLabel"
coinsLabel.Size = UDim2.new(1, -24, 0, 34)
coinsLabel.Position = UDim2.new(0, 12, 0, 8)
coinsLabel.BackgroundTransparency = 1
coinsLabel.Font = Enum.Font.GothamBlack
coinsLabel.TextSize = 24
coinsLabel.TextXAlignment = Enum.TextXAlignment.Left
coinsLabel.TextColor3 = Color3.fromRGB(255, 220, 96)
coinsLabel.Text = "COINS: 0"
coinsLabel.Parent = topCard

local comboLabel = Instance.new("TextLabel")
comboLabel.Name = "ComboLabel"
comboLabel.Size = UDim2.new(1, -24, 0, 24)
comboLabel.Position = UDim2.new(0, 12, 0, 44)
comboLabel.BackgroundTransparency = 1
comboLabel.Font = Enum.Font.GothamBold
comboLabel.TextSize = 16
comboLabel.TextXAlignment = Enum.TextXAlignment.Left
comboLabel.TextColor3 = Color3.fromRGB(0, 229, 255)
comboLabel.Text = "COMBO x1.0  |  PITY 0/12"
comboLabel.Parent = topCard

local comboScale = Instance.new("UIScale")
comboScale.Scale = 1
comboScale.Parent = comboLabel

local feverBg = Instance.new("Frame")
feverBg.Name = "FeverBarBg"
feverBg.Size = UDim2.new(1, -24, 0, 12)
feverBg.Position = UDim2.new(0, 12, 0, 74)
feverBg.BackgroundColor3 = Color3.fromRGB(36, 42, 68)
feverBg.BorderSizePixel = 0
feverBg.Parent = topCard

local feverFill = Instance.new("Frame")
feverFill.Name = "FeverFill"
feverFill.Size = UDim2.new(0, 0, 1, 0)
feverFill.BackgroundColor3 = Color3.fromRGB(255, 110, 199)
feverFill.BorderSizePixel = 0
feverFill.Parent = feverBg

local pityBg = Instance.new("Frame")
pityBg.Name = "PityBarBg"
pityBg.Size = UDim2.new(1, -24, 0, 8)
pityBg.Position = UDim2.new(0, 12, 0, 94)
pityBg.BackgroundColor3 = Color3.fromRGB(36, 42, 68)
pityBg.BorderSizePixel = 0
pityBg.Parent = topCard

local pityFill = Instance.new("Frame")
pityFill.Name = "PityFill"
pityFill.Size = UDim2.new(0, 0, 1, 0)
pityFill.BackgroundColor3 = Color3.fromRGB(255, 208, 64)
pityFill.BorderSizePixel = 0
pityFill.Parent = pityBg

local rebirthBtn = Instance.new("TextButton")
rebirthBtn.Name = "RebirthButton"
rebirthBtn.Size = UDim2.new(0, 196, 0, 44)
rebirthBtn.Position = UDim2.new(1, -216, 1, -66)
rebirthBtn.BackgroundColor3 = Color3.fromRGB(168, 85, 247)
rebirthBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
rebirthBtn.Font = Enum.Font.GothamBlack
rebirthBtn.TextSize = 15
rebirthBtn.Text = "REBIRTH (3000)"
rebirthBtn.BorderSizePixel = 0
rebirthBtn.Parent = ui

local rbCorner = Instance.new("UICorner")
rbCorner.CornerRadius = UDim.new(0, 12)
rbCorner.Parent = rebirthBtn

local dashPill = Instance.new("TextLabel")
dashPill.Name = "DashPill"
dashPill.Size = UDim2.new(0, 150, 0, 36)
dashPill.Position = UDim2.new(0, 20, 1, -58)
dashPill.BackgroundColor3 = Color3.fromRGB(0, 196, 224)
dashPill.TextColor3 = Color3.fromRGB(12, 16, 28)
dashPill.Font = Enum.Font.GothamBlack
dashPill.TextSize = 14
dashPill.Text = "[Q] DASH READY"
dashPill.BorderSizePixel = 0
dashPill.Parent = ui

local dpCorner = Instance.new("UICorner")
dpCorner.CornerRadius = UDim.new(0, 10)
dpCorner.Parent = dashPill

local playerGui = player:WaitForChild("PlayerGui")
ui.Parent = playerGui

local chime = Instance.new("Sound")
chime.Name = "OrbChime"
chime.SoundId = "rbxassetid://9114488953"
chime.Volume = 0.45
chime.Parent = SoundService

local trauma = 0
local targetFov = 70
local lastDashTrigger = -10
local lastStateCoins = 0
local lastRebirthCost = 3000
local localCollectDebounce: { [number]: number } = {}

local function popComboBadge()
	comboScale.Scale = 1.24
	local tw = TweenService:Create(comboScale, TweenInfo.new(0.22, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {
		Scale = 1.0,
	})
	tw:Play()
end

local function spawnFloatingPopup(worldPos: Vector3, text: string, color: Color3)
	local anchor = Instance.new("Part")
	anchor.Name = "PopupAnchor"
	anchor.Size = Vector3.new(0.2, 0.2, 0.2)
	anchor.Anchored = true
	anchor.CanCollide = false
	anchor.Transparency = 1
	anchor.Position = worldPos + Vector3.new(0, 2.2, 0)
	anchor.Parent = workspace

	local bb = Instance.new("BillboardGui")
	bb.Size = UDim2.new(0, 180, 0, 48)
	bb.AlwaysOnTop = true
	bb.Adornee = anchor

	local lbl = Instance.new("TextLabel")
	lbl.Size = UDim2.new(1, 0, 1, 0)
	lbl.BackgroundTransparency = 1
	lbl.Font = Enum.Font.GothamBlack
	lbl.TextSize = 24
	lbl.TextColor3 = color
	lbl.TextStrokeTransparency = 0.2
	lbl.Text = text
	lbl.Parent = bb
	bb.Parent = anchor

	local rise = TweenService:Create(anchor, TweenInfo.new(0.75, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Position = anchor.Position + Vector3.new(0, 4.5, 0),
	})
	local fade = TweenService:Create(lbl, TweenInfo.new(0.75, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
		TextTransparency = 1,
		TextStrokeTransparency = 1,
	})
	rise:Play()
	fade:Play()
	task.delay(0.8, function()
		if anchor.Parent then
			anchor:Destroy()
		end
	end)
end

local function performDashImpulse(dir: Vector3)
	local char = player.Character
	local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
	if not hrp or not hrp:IsA("BasePart") then
		return
	end
	local att = hrp:FindFirstChild("DashAtt")
	if not att then
		att = Instance.new("Attachment")
		att.Name = "DashAtt"
		att.Parent = hrp
	end
	local lv = Instance.new("LinearVelocity")
	lv.Attachment0 = att :: Attachment
	lv.MaxForce = 90000
	lv.VectorVelocity = dir * 68
	lv.Parent = hrp
	targetFov = 86
	trauma = math.min(1, trauma + 0.25)
	task.delay(0.16, function()
		if lv.Parent then
			lv:Destroy()
		end
	end)
end

stateSync.OnClientEvent:Connect(function(payload: any)
	if typeof(payload) ~= "table" then
		return
	end
	local coins = if typeof(payload.coins) == "number" then payload.coins else 0
	local combo = if typeof(payload.combo) == "number" then payload.combo else 0
	local mult = if typeof(payload.multiplier) == "number" then payload.multiplier else 1
	local pity = if typeof(payload.pityCount) == "number" then payload.pityCount else 0
	local pityCap = if typeof(payload.pityHardCap) == "number" then payload.pityHardCap else 12
	local feverRem = if typeof(payload.feverRemaining) == "number" then payload.feverRemaining else 0
	local feverDur = if typeof(payload.feverDuration) == "number" then payload.feverDuration else 8
	local rbCost = if typeof(payload.rebirthCost) == "number" then payload.rebirthCost else 3000

	lastStateCoins = coins
	lastRebirthCost = rbCost
	coinsLabel.Text = "COINS: " .. tostring(coins)
	comboLabel.Text = string.format("COMBO %d (x%.1f)  |  PITY %d/%d", combo, mult, pity, pityCap)

	local pityRatio = math.clamp(pity / math.max(1, pityCap), 0, 1)
	TweenService:Create(pityFill, TweenInfo.new(0.15), { Size = UDim2.new(pityRatio, 0, 1, 0) }):Play()

	local feverRatio = math.clamp(feverRem / math.max(0.1, feverDur), 0, 1)
	TweenService:Create(feverFill, TweenInfo.new(0.15), { Size = UDim2.new(feverRatio, 0, 1, 0) }):Play()
	if feverRem > 0 then
		targetFov = 84
		cardStroke.Color = Color3.fromRGB(255, 110, 199)
	else
		targetFov = 70
		cardStroke.Color = Color3.fromRGB(0, 229, 255)
	end

	local ready = coins >= rbCost
	rebirthBtn.Text = if ready then "REBIRTH NOW!" else ("REBIRTH (" .. tostring(rbCost) .. ")")
	rebirthBtn.BackgroundColor3 = if ready then Color3.fromRGB(255, 196, 48) else Color3.fromRGB(110, 72, 160)
end)

juiceEvent.OnClientEvent:Connect(function(payload: any)
	if typeof(payload) ~= "table" then
		return
	end
	if payload.kind == "collect" then
		local combo = if typeof(payload.combo) == "number" then payload.combo else 1
		local pitchIdx = ((combo - 1) % #PENTATONIC) + 1
		chime.PlaybackSpeed = PENTATONIC[pitchIdx]
		chime:Play()
		popComboBadge()
		local pos = if typeof(payload.position) == "Vector3" then payload.position else Vector3.zero
		local gain = if typeof(payload.coinsGained) == "number" then payload.coinsGained else 0
		local tierId = if typeof(payload.tierId) == "string" then payload.tierId else "Standard"
		local col = if typeof(payload.color) == "Color3" then payload.color else Color3.fromRGB(0, 229, 255)
		local tag = if tierId == "Jackpot" then ("JACKPOT! +" .. tostring(gain)) else ("+" .. tostring(gain))
		spawnFloatingPopup(pos, tag, col)
		if tierId == "Jackpot" then
			trauma = 1.0
			targetFov = 88
		elseif tierId == "Mega" then
			trauma = math.min(1, trauma + 0.55)
		elseif payload.feverTriggered then
			trauma = math.min(1, trauma + 0.65)
		end
	elseif payload.kind == "dash" then
		if typeof(payload.direction) == "Vector3" then
			performDashImpulse(payload.direction)
		end
	elseif payload.kind == "rebirth" then
		trauma = 0.85
		local char = player.Character
		local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
		if hrp and hrp:IsA("BasePart") then
			spawnFloatingPopup(hrp.Position, "REBIRTH x" .. tostring(payload.bonus or 1), Color3.fromRGB(255, 220, 96))
		end
	end
end)

rebirthBtn.Activated:Connect(function()
	if lastStateCoins >= lastRebirthCost then
		requestRebirth:FireServer(true)
	end
end)

UserInputService.InputBegan:Connect(function(input: InputObject, gameProcessed: boolean)
	if gameProcessed then
		return
	end
	if input.KeyCode == Enum.KeyCode.Q then
		local now = os.clock()
		if now - lastDashTrigger < 2.0 then
			return
		end
		lastDashTrigger = now
		local look = if camera then camera.CFrame.LookVector else Vector3.new(0, 0, -1)
		local flat = Vector3.new(look.X, 0, look.Z)
		if flat.Magnitude > 0.05 then
			requestDash:FireServer(flat.Unit)
		end
	end
end)

RunService.RenderStepped:Connect(function(dt: number)
	if not camera then
		return
	end
	camera.FieldOfView = camera.FieldOfView + (targetFov - camera.FieldOfView) * math.min(1, dt * 7)
	if targetFov > 70 then
		targetFov = math.max(70, targetFov - dt * 10)
	end
	if trauma > 0 then
		local shake = trauma * trauma * 0.45
		local sx = (math.sin(os.clock() * 47) * shake)
		local sy = (math.cos(os.clock() * 53) * shake)
		camera.CFrame = camera.CFrame * CFrame.Angles(sx * 0.04, sy * 0.04, 0)
		trauma = math.max(0, trauma - dt * 2.2)
	end

	local dashLeft = math.max(0, 2.0 - (os.clock() - lastDashTrigger))
	if dashLeft > 0 then
		dashPill.Text = string.format("[Q] %.1fs", dashLeft)
		dashPill.BackgroundColor3 = Color3.fromRGB(62, 72, 98)
		dashPill.TextColor3 = Color3.fromRGB(220, 228, 244)
	else
		dashPill.Text = "[Q] DASH READY"
		dashPill.BackgroundColor3 = Color3.fromRGB(0, 196, 224)
		dashPill.TextColor3 = Color3.fromRGB(12, 16, 28)
	end

	local char = player.Character
	local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
	if hrp and hrp:IsA("BasePart") then
		local now = os.clock()
		for _, inst in CollectionService:GetTagged("SurgeOrb") do
			if inst:IsA("BasePart") and inst.Transparency < 0.5 then
				local orbId = inst:GetAttribute("OrbId")
				if typeof(orbId) == "number" then
					if (hrp.Position - inst.Position).Magnitude <= 8.5 then
						if now - (localCollectDebounce[orbId] or 0) > 0.35 then
							localCollectDebounce[orbId] = now
							requestCollect:FireServer(orbId)
						end
					end
				end
			end
		end
	end
end)
