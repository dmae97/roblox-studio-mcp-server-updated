--!strict
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local CollectionService = game:GetService("CollectionService")
local DataStoreService = game:GetService("DataStoreService")
local PolicyService = game:GetService("PolicyService")
local AnalyticsService = game:GetService("AnalyticsService")
local Lighting = game:GetService("Lighting")

local Shared = ReplicatedStorage:WaitForChild("Shared")
local DomainKernel = require(Shared:WaitForChild("DomainKernel"))
local ArenaLayout = require(Shared:WaitForChild("ArenaLayout"))

local DATA_STORE = DataStoreService:GetDataStore("DopamineSurge_V1")
local RNG = Random.new(20261226)
local ORB_RESPAWN_SEC = 5.5
local DASH_COOLDOWN_SEC = 2.0

local playerStates: { [number]: DomainKernel.PlayerState } = {}
local sessionLoaded: { [number]: boolean } = {}
local paidRandomRestricted: { [number]: boolean } = {}
local orbParts: { [number]: BasePart } = {}
local orbReadyAt: { [number]: number } = {}
local padCooldowns: { [number]: number } = {}

local function ensureFolder(parent: Instance, name: string): Folder
	local existing = parent:FindFirstChild(name)
	if existing and existing:IsA("Folder") then
		return existing
	end
	local folder = Instance.new("Folder")
	folder.Name = name
	folder.Parent = parent
	return folder
end

local function ensureRemoteEvent(parent: Instance, name: string): RemoteEvent
	local existing = parent:FindFirstChild(name)
	if existing and existing:IsA("RemoteEvent") then
		return existing
	end
	local ev = Instance.new("RemoteEvent")
	ev.Name = name
	ev.Parent = parent
	return ev
end

local remotes = ensureFolder(ReplicatedStorage, "DDDRemotes")
local requestCollect = remotes:FindFirstChild("RequestCollect") :: RemoteEvent?
if not requestCollect then
	local ev = Instance.new("RemoteEvent")
	ev.Name = "RequestCollect"
	ev.Parent = remotes
	requestCollect = ev
end
local requestDash = remotes:FindFirstChild("RequestDash") :: RemoteEvent?
if not requestDash then
	local ev = Instance.new("RemoteEvent")
	ev.Name = "RequestDash"
	ev.Parent = remotes
	requestDash = ev
end
local requestRebirth = remotes:FindFirstChild("RequestRebirth") :: RemoteEvent?
if not requestRebirth then
	local ev = Instance.new("RemoteEvent")
	ev.Name = "RequestRebirth"
	ev.Parent = remotes
	requestRebirth = ev
end
local stateSync = ensureRemoteEvent(remotes, "StateSync")
local juiceEvent = ensureRemoteEvent(remotes, "JuiceEvent")

local function logFunnelStep(player: Player, state: DomainKernel.PlayerState, step: number, stepName: string)
	if state.funnelStage >= step then
		return
	end
	state.funnelStage = step
	pcall(function()
		AnalyticsService:LogOnboardingFunnelStepEvent(player, step, stepName)
	end)
end

local function updateLeaderstats(player: Player, state: DomainKernel.PlayerState)
	local ls = player:FindFirstChild("leaderstats")
	if not ls then
		return
	end
	local coinsVal = ls:FindFirstChild("Coins")
	if coinsVal and coinsVal:IsA("IntValue") then
		coinsVal.Value = state.coins
	end
	local rebirthsVal = ls:FindFirstChild("Rebirths")
	if rebirthsVal and rebirthsVal:IsA("IntValue") then
		rebirthsVal.Value = state.rebirths
	end
	local bestComboVal = ls:FindFirstChild("BestCombo")
	if bestComboVal and bestComboVal:IsA("IntValue") then
		bestComboVal.Value = state.bestCombo
	end
end

local function pushState(player: Player)
	local state = playerStates[player.UserId]
	if not state then
		return
	end
	updateLeaderstats(player, state)
	local now = os.clock()
	local isFever = now < state.feverUntil
	local payload = {
		coins = state.coins,
		combo = state.combo,
		bestCombo = state.bestCombo,
		pityCount = state.pityCount,
		pityHardCap = DomainKernel.Config.PITY_HARD_CAP,
		rebirths = state.rebirths,
		rebirthCost = DomainKernel.computeRebirthCost(state.rebirths),
		rebirthBonus = DomainKernel.computeRebirthBonus(state.rebirths),
		feverRemaining = math.max(0, state.feverUntil - now),
		feverDuration = DomainKernel.Config.FEVER_DURATION_SEC,
		multiplier = DomainKernel.computeEffectiveMultiplier(math.max(1, state.combo), isFever),
		comboWindowRemaining = math.max(0, DomainKernel.Config.COMBO_WINDOW_SEC - (now - state.lastCollectAt)),
		comboWindowSec = DomainKernel.Config.COMBO_WINDOW_SEC,
		jackpots = state.jackpots,
		policyRestricted = paidRandomRestricted[player.UserId] == true,
	}
	stateSync:FireClient(player, payload)
end

local function buildArena()
	local old = workspace:FindFirstChild("SurgeArena")
	if old then
		old:Destroy()
	end
	local arenaFolder = Instance.new("Folder")
	arenaFolder.Name = "SurgeArena"
	arenaFolder.Parent = workspace

	Lighting.ClockTime = 0.5
	Lighting.Brightness = 2.0
	Lighting.Ambient = Color3.fromRGB(28, 32, 58)
	Lighting.OutdoorAmbient = Color3.fromRGB(36, 44, 78)

	local floor = Instance.new("Part")
	floor.Name = "ArenaFloor"
	floor.Shape = Enum.PartType.Cylinder
	floor.Size = Vector3.new(2, ArenaLayout.ArenaConfig.ARENA_RADIUS * 2, ArenaLayout.ArenaConfig.ARENA_RADIUS * 2)
	floor.CFrame = CFrame.new(0, ArenaLayout.ArenaConfig.GROUND_Y - 1, 0) * CFrame.Angles(0, 0, math.pi / 2)
	floor.Material = Enum.Material.Basalt
	floor.Color = Color3.fromRGB(20, 24, 38)
	floor.Anchored = true
	floor.Parent = arenaFolder

	local ringRadii = { 26, 48, 70 }
	local ringColors = {
		Color3.fromRGB(0, 229, 255),
		Color3.fromRGB(168, 85, 247),
		Color3.fromRGB(255, 110, 199),
	}
	for i, r in ringRadii do
		local ring = Instance.new("Part")
		ring.Name = "NeonRing_" .. tostring(i)
		ring.Shape = Enum.PartType.Cylinder
		ring.Size = Vector3.new(0.25, r * 2, r * 2)
		ring.CFrame = CFrame.new(0, ArenaLayout.ArenaConfig.GROUND_Y + 0.02 + i * 0.01, 0) * CFrame.Angles(0, 0, math.pi / 2)
		ring.Material = Enum.Material.Neon
		ring.Color = ringColors[i]
		ring.Transparency = 0.85
		ring.CanCollide = false
		ring.Anchored = true
		ring.Parent = arenaFolder
	end

	local spireBase = Instance.new("Part")
	spireBase.Name = "JackpotSpireBase"
	spireBase.Shape = Enum.PartType.Cylinder
	spireBase.Size = Vector3.new(2.5, 15, 15)
	spireBase.CFrame = CFrame.new(0, 1.25, 0) * CFrame.Angles(0, 0, math.pi / 2)
	spireBase.Material = Enum.Material.Slate
	spireBase.Color = Color3.fromRGB(36, 40, 64)
	spireBase.Anchored = true
	spireBase.Parent = arenaFolder

	local spireCore = Instance.new("Part")
	spireCore.Name = "JackpotSpireCore"
	spireCore.Shape = Enum.PartType.Ball
	spireCore.Size = Vector3.new(7, 7, 7)
	spireCore.Position = Vector3.new(0, 10, 0)
	spireCore.Material = Enum.Material.Neon
	spireCore.Color = Color3.fromRGB(255, 208, 64)
	spireCore.Anchored = true
	spireCore.Parent = arenaFolder

	local spireLight = Instance.new("PointLight")
	spireLight.Color = Color3.fromRGB(255, 208, 64)
	spireLight.Brightness = 3.0
	spireLight.Range = 42
	spireLight.Parent = spireCore

	for _, existing in workspace:GetChildren() do
		if existing:IsA("SpawnLocation") then
			if Vector3.new(existing.Position.X, 0, existing.Position.Z).Magnitude < 9 then
				existing.Neutral = false
				existing.Enabled = false
			end
		end
	end

	local spawnPad = Instance.new("SpawnLocation")
	spawnPad.Name = "ArenaSpawn"
	spawnPad.Size = Vector3.new(6, 1, 6)
	spawnPad.Position = Vector3.new(0, ArenaLayout.ArenaConfig.GROUND_Y + 0.5, 10.5)
	spawnPad.Anchored = true
	spawnPad.Material = Enum.Material.Neon
	spawnPad.Color = Color3.fromRGB(0, 229, 255)
	spawnPad.Neutral = true
	spawnPad.Duration = 0
	spawnPad.Parent = arenaFolder

	for _, padDef in ArenaLayout.JumpPads do
		local pad = Instance.new("Part")
		pad.Name = padDef.name
		pad.Shape = Enum.PartType.Cylinder
		pad.Size = Vector3.new(1.0, padDef.radius * 2, padDef.radius * 2)
		pad.CFrame = CFrame.new(padDef.x, padDef.y, padDef.z) * CFrame.Angles(0, 0, math.pi / 2)
		pad.Material = Enum.Material.Neon
		pad.Color = Color3.fromRGB(0, 255, 170)
		pad.Anchored = true
		pad.Parent = arenaFolder

		local light = Instance.new("PointLight")
		light.Color = Color3.fromRGB(0, 255, 170)
		light.Brightness = 2.0
		light.Range = 18
		light.Parent = pad

		pad.Touched:Connect(function(hit: BasePart)
			local char = hit.Parent
			if not char then
				return
			end
			local plr = Players:GetPlayerFromCharacter(char)
			if not plr then
				return
			end
			local now = os.clock()
			if now - (padCooldowns[plr.UserId] or 0) < 0.75 then
				return
			end
			padCooldowns[plr.UserId] = now
			local hrp = char:FindFirstChild("HumanoidRootPart")
			if hrp and hrp:IsA("BasePart") then
				local att = hrp:FindFirstChild("JumpBoostAtt")
				if not att then
					att = Instance.new("Attachment")
					att.Name = "JumpBoostAtt"
					att.Parent = hrp
				end
				local lv = Instance.new("LinearVelocity")
				lv.Attachment0 = att :: Attachment
				lv.MaxForce = 120000
				local inward = Vector3.new(-padDef.x, 0, -padDef.z)
				local horiz = if inward.Magnitude > 0.1 then inward.Unit * 32 else Vector3.zero
				lv.VectorVelocity = horiz + Vector3.new(0, 68, 0)
				lv.Parent = hrp
				task.delay(0.18, function()
					if lv.Parent then
						lv:Destroy()
					end
				end)
			end
		end)
	end

	local tierColorById: { [string]: Color3 } = {}
	for _, t in DomainKernel.Tiers do
		tierColorById[t.id] = t.color
	end

	for _, orbDef in ArenaLayout.Orbs do
		local orb = Instance.new("Part")
		orb.Name = "SurgeOrb_" .. tostring(orbDef.id)
		orb.Shape = Enum.PartType.Ball
		local d = orbDef.radius * 2
		orb.Size = Vector3.new(d, d, d)
		orb.Position = Vector3.new(orbDef.x, orbDef.y, orbDef.z)
		orb.Material = Enum.Material.Neon
		orb.Color = tierColorById[orbDef.visualTier] or Color3.fromRGB(0, 229, 255)
		orb.Anchored = true
		orb.CanCollide = false
		orb:SetAttribute("OrbId", orbDef.id)
		orb:SetAttribute("BaseY", orbDef.y)
		orb.Parent = arenaFolder
		CollectionService:AddTag(orb, "SurgeOrb")

		local light = Instance.new("PointLight")
		light.Color = orb.Color
		light.Brightness = 1.8
		light.Range = 14
		light.Parent = orb

		local sparks = Instance.new("ParticleEmitter")
		sparks.Rate = 8
		sparks.Lifetime = NumberRange.new(0.4, 0.8)
		sparks.Speed = NumberRange.new(1, 3)
		sparks.LightEmission = 1
		sparks.Color = ColorSequence.new(orb.Color)
		sparks.Parent = orb

		orbParts[orbDef.id] = orb
		orbReadyAt[orbDef.id] = 0
	end
end

local function handleCollectOrb(player: Player, orbId: number)
	local state = playerStates[player.UserId]
	local orb = orbParts[orbId]
	if not state or not orb then
		return
	end
	local now = os.clock()
	if now < (orbReadyAt[orbId] or 0) then
		return
	end
	if now - state.lastCollectAt < DomainKernel.Config.COLLECT_COOLDOWN_SEC then
		return
	end
	local char = player.Character
	local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
	if not hrp or not hrp:IsA("BasePart") then
		return
	end
	if (hrp.Position - orb.Position).Magnitude > DomainKernel.Config.MAX_COLLECT_DISTANCE then
		return
	end

	orbReadyAt[orbId] = now + ORB_RESPAWN_SEC
	orb.Transparency = 0.88
	local light = orb:FindFirstChildOfClass("PointLight")
	if light then
		light.Enabled = false
	end
	local pos = orb.Position

	local rollBps = RNG:NextInteger(0, DomainKernel.Config.TOTAL_BPS - 1)
	local res = DomainKernel.applyOrbCollection(state, now, rollBps)

	logFunnelStep(player, state, 2, "FirstOrbCollected")
	if res.feverTriggered then
		logFunnelStep(player, state, 3, "FirstFeverTriggered")
	end

	juiceEvent:FireClient(player, {
		kind = "collect",
		position = pos,
		tierId = res.tier.id,
		coinsGained = res.coinsGained,
		combo = res.combo,
		multiplier = res.multiplier,
		pityTriggered = res.pityTriggered,
		feverTriggered = res.feverTriggered,
		color = res.tier.color,
	})
	pushState(player)

	task.delay(ORB_RESPAWN_SEC, function()
		if orb.Parent then
			orb.Transparency = 0
			if light then
				light.Enabled = true
			end
		end
	end)
end

(requestCollect :: RemoteEvent).OnServerEvent:Connect(function(player: Player, rawOrbId: any)
	if typeof(rawOrbId) ~= "number" then
		return
	end
	local orbId = DomainKernel.validateOrbIndex(rawOrbId, #ArenaLayout.Orbs)
	if not orbId then
		return
	end
	handleCollectOrb(player, orbId)
end)

(requestDash :: RemoteEvent).OnServerEvent:Connect(function(player: Player, rawDir: any)
	if typeof(rawDir) ~= "Vector3" then
		return
	end
	local state = playerStates[player.UserId]
	if not state then
		return
	end
	local now = os.clock()
	if now - state.lastDashAt < DASH_COOLDOWN_SEC then
		return
	end
	local dir = DomainKernel.validateDashDir(rawDir)
	if not dir then
		return
	end
	local char = player.Character
	local hrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
	if not hrp or not hrp:IsA("BasePart") then
		return
	end
	state.lastDashAt = now
	juiceEvent:FireClient(player, {
		kind = "dash",
		direction = dir,
		cooldownSec = DASH_COOLDOWN_SEC,
	})
end)

(requestRebirth :: RemoteEvent).OnServerEvent:Connect(function(player: Player, confirmFlag: any)
	if typeof(confirmFlag) ~= "boolean" or confirmFlag ~= true then
		return
	end
	local state = playerStates[player.UserId]
	if not state then
		return
	end
	local ok, _nextCost = DomainKernel.tryRebirth(state)
	if not ok then
		return
	end
	logFunnelStep(player, state, 4, "FirstRebirthCompleted")
	juiceEvent:FireClient(player, {
		kind = "rebirth",
		rebirths = state.rebirths,
		bonus = DomainKernel.computeRebirthBonus(state.rebirths),
	})
	pushState(player)
end)

local function savePlayerData(player: Player)
	local userId = player.UserId
	local state = playerStates[userId]
	if not state or sessionLoaded[userId] ~= true then
		return
	end
	local key = "player_" .. tostring(userId)
	local ok, err = pcall(function()
		DATA_STORE:UpdateAsync(key, function(existing: any)
			local data = if typeof(existing) == "table" then existing else {}
			data.DataVersion = DomainKernel.Config.DATA_VERSION
			data.coins = state.coins
			data.totalEarned = state.totalEarned
			data.rebirths = state.rebirths
			data.bestCombo = state.bestCombo
			data.jackpots = state.jackpots
			data.orbsCollected = state.orbsCollected
			data.funnelStage = state.funnelStage
			return data
		end)
	end)
	if not ok then
		warn("[DopamineSurge] Save failed for " .. tostring(userId) .. ": " .. tostring(err))
	end
end

local function onPlayerAdded(player: Player)
	local state = DomainKernel.newPlayerState()
	playerStates[player.UserId] = state
	sessionLoaded[player.UserId] = false

	local ls = Instance.new("Folder")
	ls.Name = "leaderstats"
	local coinsVal = Instance.new("IntValue")
	coinsVal.Name = "Coins"
	coinsVal.Value = 0
	coinsVal.Parent = ls
	local rebirthsVal = Instance.new("IntValue")
	rebirthsVal.Name = "Rebirths"
	rebirthsVal.Value = 0
	rebirthsVal.Parent = ls
	local bestComboVal = Instance.new("IntValue")
	bestComboVal.Name = "BestCombo"
	bestComboVal.Value = 0
	bestComboVal.Parent = ls
	ls.Parent = player

	local policyOk, policyInfo = pcall(function()
		return PolicyService:GetPolicyInfoForPlayerAsync(player)
	end)
	if policyOk and typeof(policyInfo) == "table" then
		paidRandomRestricted[player.UserId] = policyInfo.ArePaidRandomItemsRestricted == true
	else
		paidRandomRestricted[player.UserId] = true
	end

	local key = "player_" .. tostring(player.UserId)
	local loadOk, saved = pcall(function()
		return DATA_STORE:GetAsync(key)
	end)
	if loadOk then
		sessionLoaded[player.UserId] = true
		if typeof(saved) == "table" then
			state.coins = if typeof(saved.coins) == "number" then saved.coins else 0
			state.totalEarned = if typeof(saved.totalEarned) == "number" then saved.totalEarned else 0
			state.rebirths = if typeof(saved.rebirths) == "number" then saved.rebirths else 0
			state.bestCombo = if typeof(saved.bestCombo) == "number" then saved.bestCombo else 0
			state.jackpots = if typeof(saved.jackpots) == "number" then saved.jackpots else 0
			state.orbsCollected = if typeof(saved.orbsCollected) == "number" then saved.orbsCollected else 0
			state.funnelStage = if typeof(saved.funnelStage) == "number" then saved.funnelStage else 0
		end
	end

	logFunnelStep(player, state, 1, "JoinedArena")
	pushState(player)
end

Players.PlayerAdded:Connect(onPlayerAdded)
Players.PlayerRemoving:Connect(function(player: Player)
	savePlayerData(player)
	playerStates[player.UserId] = nil
	sessionLoaded[player.UserId] = nil
	paidRandomRestricted[player.UserId] = nil
	padCooldowns[player.UserId] = nil
end)

for _, plr in Players:GetPlayers() do
	task.spawn(onPlayerAdded, plr)
end

game:BindToClose(function()
	for _, plr in Players:GetPlayers() do
		savePlayerData(plr)
	end
end)

buildArena()

for orbId, orb in orbParts do
	orb.Touched:Connect(function(hit: BasePart)
		local char = hit.Parent
		if not char then
			return
		end
		local plr = Players:GetPlayerFromCharacter(char)
		if plr then
			handleCollectOrb(plr, orbId)
		end
	end)
end

task.spawn(function()
	while true do
		task.wait(0.05)
		local t = os.clock()
		for orbId, orb in orbParts do
			if orb.Parent then
				local baseY = (orb:GetAttribute("BaseY") :: number?) or 3.5
				local bob = math.sin(t * 2.8 + orbId * 0.7) * 0.45
				orb.Position = Vector3.new(orb.Position.X, baseY + bob, orb.Position.Z)
			end
		end
	end
end)
