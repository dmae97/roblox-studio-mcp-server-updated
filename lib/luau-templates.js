'use strict';

function sanitizeIdentifier(name, fallback) {
  const cleaned = String(name || '').replace(/[^A-Za-z0-9_]/g, '');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

const TEMPLATES = {
  leaderstats: {
    name: 'leaderstats',
    title: 'Player Leaderstats (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/Leaderstats.server.luau',
    description: 'Creates player leaderstats folder with customizable stats (Coins, Level, etc.).',
    build: ({ name = 'Leaderstats', stats = ['Coins', 'Level'] } = {}) => {
      const statList = Array.isArray(stats) && stats.length > 0 ? stats : ['Coins', 'Level'];
      const statLines = statList
        .map((s) => {
          const id = sanitizeIdentifier(s, 'Points');
          return `\tlocal ${id.toLowerCase()} = Instance.new("IntValue")\n\t${id.toLowerCase()}.Name = "${id}"\n\t${id.toLowerCase()}.Value = 0\n\t${id.toLowerCase()}.Parent = leaderstats`;
        })
        .join('\n\n');
      return `--!strict
-- ${name}: Initializes player leaderstats on join
local Players = game:GetService("Players")

local function onPlayerAdded(player: Player)
\tlocal leaderstats = Instance.new("Folder")
\tleaderstats.Name = "leaderstats"

${statLines}

\tleaderstats.Parent = player
end

Players.PlayerAdded:Connect(onPlayerAdded)
for _, player in ipairs(Players:GetPlayers()) do
\ttask.spawn(onPlayerAdded, player)
end
`;
    },
  },

  datastore: {
    name: 'datastore',
    title: 'Safe DataStore Manager (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/DataManager.server.luau',
    description: 'pcall-protected DataStore save/load with retry backoff, autosave, and BindToClose.',
    build: ({ name = 'PlayerData_v1' } = {}) => {
      const storeName = String(name).replace(/"/g, '');
      return `--!strict
-- Safe DataStore manager with retry, autosave, and BindToClose
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

export type PlayerProfile = {
\tCoins: number,
\tLevel: number,
\tXP: number,
\tDataVersion: number,
}

local DEFAULT_DATA: PlayerProfile = {
\tCoins = 0,
\tLevel = 1,
\tXP = 0,
\tDataVersion = 1,
}

local playerStore = DataStoreService:GetDataStore("${storeName}")
local sessionData: { [number]: PlayerProfile } = {}
local sessionLoaded: { [number]: boolean } = {}

local function cloneDefaults(): PlayerProfile
\treturn {
\t\tCoins = DEFAULT_DATA.Coins,
\t\tLevel = DEFAULT_DATA.Level,
\t\tXP = DEFAULT_DATA.XP,
\t\tDataVersion = DEFAULT_DATA.DataVersion,
\t}
end

local function retryAsync<T>(attempts: number, fn: () -> T): (boolean, T | string)
\tlocal lastErr: any = nil
\tfor attempt = 1, attempts do
\t\tlocal ok, result = pcall(fn)
\t\tif ok then
\t\t\treturn true, result
\t\tend
\t\tlastErr = result
\t\ttask.wait(attempt * 1.5)
\tend
\treturn false, tostring(lastErr)
end

local function loadPlayer(player: Player)
\tlocal key = "Player_" .. tostring(player.UserId)
\tlocal ok, saved = retryAsync(3, function()
\t\treturn playerStore:GetAsync(key)
\tend)

\tlocal profile = cloneDefaults()
\tif ok then
\t\tsessionLoaded[player.UserId] = true
\t\tif typeof(saved) == "table" then
\t\t\tprofile.Coins = if typeof(saved.Coins) == "number" then saved.Coins else profile.Coins
\t\t\tprofile.Level = if typeof(saved.Level) == "number" then saved.Level else profile.Level
\t\t\tprofile.XP = if typeof(saved.XP) == "number" then saved.XP else profile.XP
\t\t\tprofile.DataVersion = if typeof(saved.DataVersion) == "number" then saved.DataVersion else 1
\t\tend
\telse
\t\t-- Never overwrite persisted data on a failed load
\t\tsessionLoaded[player.UserId] = false
\t\twarn("[DataManager] Failed to load", player.Name, saved)
\tend

\tsessionData[player.UserId] = profile

\tlocal leaderstats = Instance.new("Folder")
\tleaderstats.Name = "leaderstats"

\tlocal coins = Instance.new("IntValue")
\tcoins.Name = "Coins"
\tcoins.Value = profile.Coins
\tcoins.Parent = leaderstats

\tlocal level = Instance.new("IntValue")
\tlevel.Name = "Level"
\tlevel.Value = profile.Level
\tlevel.Parent = leaderstats

\tcoins.Changed:Connect(function(newVal)
\t\tif sessionData[player.UserId] then
\t\t\tsessionData[player.UserId].Coins = newVal
\t\tend
\tend)
\tlevel.Changed:Connect(function(newVal)
\t\tif sessionData[player.UserId] then
\t\t\tsessionData[player.UserId].Level = newVal
\t\tend
\tend)

\tleaderstats.Parent = player
end

local function savePlayer(player: Player)
\tlocal profile = sessionData[player.UserId]
\tif not profile or not sessionLoaded[player.UserId] then
\t\treturn
\tend
\tlocal key = "Player_" .. tostring(player.UserId)
\tlocal ok, err = retryAsync(3, function()
\t\tplayerStore:UpdateAsync(key, function(oldData)
\t\t\tlocal prevVer = if typeof(oldData) == "table" and typeof(oldData.DataVersion) == "number" then oldData.DataVersion else 0
\t\t\tprofile.DataVersion = math.max(prevVer, profile.DataVersion) + 1
\t\t\treturn profile
\t\tend)
\t\treturn true
\tend)
\tif not ok then
\t\twarn("[DataManager] Failed to save", player.Name, err)
\tend
end

Players.PlayerAdded:Connect(loadPlayer)
Players.PlayerRemoving:Connect(function(player)
\tsavePlayer(player)
\tsessionData[player.UserId] = nil
\tsessionLoaded[player.UserId] = nil
end)

for _, player in ipairs(Players:GetPlayers()) do
\ttask.spawn(loadPlayer, player)
end

game:BindToClose(function()
\tif RunService:IsStudio() then
\t\ttask.wait(1)
\t\treturn
\tend
\tfor _, player in ipairs(Players:GetPlayers()) do
\t\tsavePlayer(player)
\tend
end)
`;
    },
  },

  remote_event: {
    name: 'remote_event',
    title: 'Validated RemoteEvent Server + Client Pair',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/RemoteHandler.server.luau',
    description: 'Server-validated RemoteEvent handler with per-player rate limiting and matching client snippet.',
    build: ({ name = 'ActionEvent' } = {}) => {
      const eventName = sanitizeIdentifier(name, 'ActionEvent');
      return `--!strict
-- Server Script (ServerScriptService): Validated RemoteEvent with rate limiting
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")

local RATE_LIMIT_SECONDS = 0.25
local lastInvoke: { [number]: number } = {}

local remotesFolder = ReplicatedStorage:FindFirstChild("Remotes")
if not remotesFolder then
\tremotesFolder = Instance.new("Folder")
\tremotesFolder.Name = "Remotes"
\tremotesFolder.Parent = ReplicatedStorage
end

local remote = remotesFolder:FindFirstChild("${eventName}") :: RemoteEvent
if not remote then
\tremote = Instance.new("RemoteEvent")
\tremote.Name = "${eventName}"
\tremote.Parent = remotesFolder
end

remote.OnServerEvent:Connect(function(player: Player, action: unknown, payload: unknown)
\tlocal now = os.clock()
\tif lastInvoke[player.UserId] and (now - lastInvoke[player.UserId]) < RATE_LIMIT_SECONDS then
\t\treturn
\tend
\tlastInvoke[player.UserId] = now

\tif typeof(action) ~= "string" or #action > 64 then
\t\treturn
\tend

\tif payload ~= nil and typeof(payload) ~= "table" and typeof(payload) ~= "string" and typeof(payload) ~= "number" then
\t\treturn
\tend

\t-- Server-authoritative logic here
\tprint(string.format("[%s] %s triggered action=%s", "${eventName}", player.Name, action))
\tremote:FireClient(player, "ack", { action = action })
end)

Players.PlayerRemoving:Connect(function(player)
\tlastInvoke[player.UserId] = nil
end)
`;
    },
  },

  shop: {
    name: 'shop',
    title: 'Server-Authoritative Shop System (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/ShopServer.server.luau',
    description: 'Exploit-safe shop where item catalog & prices live strictly on the server.',
    build: ({ name = 'ShopServer' } = {}) => `--!strict
-- ${name}: Server-authoritative item shop (never trusts client price)
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")

type ShopItem = {
\tName: string,
\tPrice: number,
\tToolName: string?,
}

local CATALOG: { [string]: ShopItem } = {
\tspeed_coil = { Name = "Speed Coil", Price = 100, ToolName = "SpeedCoil" },
\tgravity_coil = { Name = "Gravity Coil", Price = 250, ToolName = "GravityCoil" },
\tsword = { Name = "Classic Sword", Price = 500, ToolName = "ClassicSword" },
}

local remotes = ReplicatedStorage:FindFirstChild("Remotes") or Instance.new("Folder")
remotes.Name = "Remotes"
remotes.Parent = ReplicatedStorage

local buyRemote = remotes:FindFirstChild("BuyItem") :: RemoteEvent
if not buyRemote then
\tbuyRemote = Instance.new("RemoteEvent")
\tbuyRemote.Name = "BuyItem"
\tbuyRemote.Parent = remotes
end

buyRemote.OnServerEvent:Connect(function(player: Player, itemId: unknown)
\tif typeof(itemId) ~= "string" then
\t\treturn
\tend

\tlocal item = CATALOG[itemId]
\tif not item then
\t\tbuyRemote:FireClient(player, false, "Unknown item.")
\t\treturn
\tend

\tlocal leaderstats = player:FindFirstChild("leaderstats")
\tlocal coins = leaderstats and leaderstats:FindFirstChild("Coins") :: IntValue?
\tif not coins or coins.Value < item.Price then
\t\tbuyRemote:FireClient(player, false, "Not enough Coins.")
\t\treturn
\tend

\tcoins.Value -= item.Price

\tif item.ToolName then
\t\tlocal toolsFolder = ServerStorage:FindFirstChild("ShopTools")
\t\tlocal template = toolsFolder and toolsFolder:FindFirstChild(item.ToolName)
\t\tif template then
\t\t\tlocal backpack = player:FindFirstChildOfClass("Backpack")
\t\t\tif backpack then
\t\t\t\ttemplate:Clone().Parent = backpack
\t\t\tend
\t\tend
\tend

\tbuyRemote:FireClient(player, true, "Purchased " .. item.Name)
end)
`,
  },

  obby_checkpoint: {
    name: 'obby_checkpoint',
    title: 'Obby Checkpoint & Respawn System (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/CheckpointSystem.server.luau',
    description: 'Tracks ordered obby checkpoints in workspace.Checkpoints with Touch debounce and auto-respawn.',
    build: () => `--!strict
-- Obby Checkpoint System: Put numbered BaseParts ("1", "2", ...) inside workspace.Checkpoints
local Players = game:GetService("Players")

local checkpointsFolder = workspace:FindFirstChild("Checkpoints")
if not checkpointsFolder then
\tcheckpointsFolder = Instance.new("Folder")
\tcheckpointsFolder.Name = "Checkpoints"
\tcheckpointsFolder.Parent = workspace
end

local debounce: { [number]: number } = {}

local function getStagePart(stageNumber: number): BasePart?
\tlocal part = checkpointsFolder:FindFirstChild(tostring(stageNumber))
\tif part and part:IsA("BasePart") then
\t\treturn part
\tend
\treturn nil
end

local function teleportToStage(character: Model, stageNumber: number)
\tlocal target = getStagePart(stageNumber)
\tif not target then
\t\treturn
\tend
\ttask.defer(function()
\t\tcharacter:PivotTo(target.CFrame + Vector3.new(0, 4, 0))
\tend)
end

for _, child in ipairs(checkpointsFolder:GetChildren()) do
\tif child:IsA("BasePart") then
\t\tlocal stageNum = tonumber(child.Name)
\t\tif stageNum then
\t\t\tchild.Touched:Connect(function(hit: BasePart)
\t\t\t\tlocal character = hit.Parent
\t\t\t\tlocal player = character and Players:GetPlayerFromCharacter(character)
\t\t\t\tif not player then
\t\t\t\t\treturn
\t\t\t\tend
\t\t\t\tlocal now = os.clock()
\t\t\t\tif debounce[player.UserId] and (now - debounce[player.UserId]) < 0.5 then
\t\t\t\t\treturn
\t\t\t\tend
\t\t\t\tdebounce[player.UserId] = now

\t\t\t\tlocal leaderstats = player:FindFirstChild("leaderstats")
\t\t\t\tlocal stage = leaderstats and leaderstats:FindFirstChild("Stage") :: IntValue?
\t\t\t\tif stage and stageNum == stage.Value + 1 then
\t\t\t\t\tstage.Value = stageNum
\t\t\t\tend
\t\t\tend)
\t\tend
\tend
end

Players.PlayerAdded:Connect(function(player: Player)
\tlocal leaderstats = player:FindFirstChild("leaderstats") or Instance.new("Folder")
\tleaderstats.Name = "leaderstats"
\tleaderstats.Parent = player

\tlocal stage = leaderstats:FindFirstChild("Stage") :: IntValue?
\tif not stage then
\t\tlocal sv = Instance.new("IntValue")
\t\tsv.Name = "Stage"
\t\tsv.Value = 1
\t\tsv.Parent = leaderstats
\t\tstage = sv
\tend

\tplayer.CharacterAdded:Connect(function(character)
\t\tif stage then
\t\t\tteleportToStage(character, stage.Value)
\t\tend
\tend)
end)
`,
  },

  tool: {
    name: 'tool',
    title: 'Cooldown Tool / Weapon Script (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'StarterPack',
    recommendedFile: 'src/server/ToolHandler.server.luau',
    description: 'Server-side Tool activation with cooldown, hit detection, and safe Humanoid damage.',
    build: ({ name = 'CustomTool' } = {}) => `--!strict
-- ${name}: Place inside a Tool instance
local tool = script.Parent :: Tool
local COOLDOWN_SECONDS = 0.6
local DAMAGE = 20
local RANGE = 8

local lastActivated = 0

tool.Activated:Connect(function()
\tlocal now = os.clock()
\tif (now - lastActivated) < COOLDOWN_SECONDS then
\t\treturn
\tend
\tlastActivated = now

\tlocal character = tool.Parent :: Model?
\tlocal root = character and character:FindFirstChild("HumanoidRootPart") :: BasePart?
\tif not character or not root then
\t\treturn
\tend

\tlocal params = OverlapParams.new()
\tparams.FilterType = Enum.RaycastFilterType.Exclude
\tparams.FilterDescendantsInstances = { character }

\tlocal hitCFrame = root.CFrame * CFrame.new(0, 0, -RANGE * 0.5)
\tlocal parts = workspace:GetPartBoundsInBox(hitCFrame, Vector3.new(5, 5, RANGE), params)
\tlocal damaged: { [Humanoid]: boolean } = {}

\tfor _, part in ipairs(parts) do
\t\tlocal model = part:FindFirstAncestorOfClass("Model")
\t\tlocal humanoid = model and model:FindFirstChildOfClass("Humanoid")
\t\tif humanoid and humanoid.Health > 0 and not damaged[humanoid] then
\t\t\tdamaged[humanoid] = true
\t\t\thumanoid:TakeDamage(DAMAGE)
\t\tend
\tend
end)
`,
  },

  npc_patrol: {
    name: 'npc_patrol',
    title: 'NPC Pathfinding Patrol (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'Workspace',
    recommendedFile: 'src/server/NpcPatrol.server.luau',
    description: 'PathfindingService patrol loop with stuck recovery and clean task.wait pacing.',
    build: () => `--!strict
-- Place inside an NPC Model containing Humanoid and HumanoidRootPart
local PathfindingService = game:GetService("PathfindingService")

local npc = script.Parent :: Model
local humanoid = npc:WaitForChild("Humanoid") :: Humanoid
local rootPart = npc:WaitForChild("HumanoidRootPart") :: BasePart

local WAYPOINTS = {
\tVector3.new(0, 0, 20),
\tVector3.new(20, 0, 20),
\tVector3.new(20, 0, 0),
\tVector3.new(0, 0, 0),
}

local origin = rootPart.Position

local function walkTo(destination: Vector3)
\tlocal path = PathfindingService:CreatePath({
\t\tAgentRadius = 2,
\t\tAgentHeight = 5,
\t\tAgentCanJump = true,
\t})

\tlocal ok = pcall(function()
\t\tpath:ComputeAsync(rootPart.Position, destination)
\tend)
\tif not ok or path.Status ~= Enum.PathStatus.Success then
\t\thumanoid:MoveTo(destination)
\t\thumanoid.MoveToFinished:Wait()
\t\treturn
\tend

\tfor _, waypoint in ipairs(path:GetWaypoints()) do
\t\tif humanoid.Health <= 0 then
\t\t\treturn
\t\tend
\t\tif waypoint.Action == Enum.PathWaypointAction.Jump then
\t\t\thumanoid.Jump = true
\t\tend
\t\thumanoid:MoveTo(waypoint.Position)
\t\thumanoid.MoveToFinished:Wait()
\tend
end

task.spawn(function()
\tlocal index = 1
\twhile humanoid.Health > 0 do
\t\tlocal offset = WAYPOINTS[index]
\t\twalkTo(origin + offset)
\t\tindex = (index % #WAYPOINTS) + 1
\t\ttask.wait(1.0)
\tend
end)
`,
  },

  ui_hud: {
    name: 'ui_hud',
    title: 'Animated Player HUD (LocalScript)',
    scriptType: 'LocalScript',
    recommendedParent: 'StarterPlayerScripts',
    recommendedFile: 'src/client/HudController.client.luau',
    description: 'Creates a responsive ScreenGui HUD synced with leaderstats and TweenService animations.',
    build: () => `--!strict
-- LocalScript (StarterPlayerScripts): Responsive Coins HUD with TweenService animation
local Players = game:GetService("Players")
local TweenService = game:GetService("TweenService")

local player = Players.LocalPlayer
local playerGui = player:WaitForChild("PlayerGui")

local screenGui = Instance.new("ScreenGui")
screenGui.Name = "MainHud"
screenGui.ResetOnSpawn = false
screenGui.IgnoreGuiInset = true

local badge = Instance.new("Frame")
badge.Name = "CoinsBadge"
badge.AnchorPoint = Vector2.new(1, 0)
badge.Position = UDim2.new(1, -20, 0, 20)
badge.Size = UDim2.fromOffset(180, 44)
badge.BackgroundColor3 = Color3.fromRGB(24, 28, 38)
badge.BackgroundTransparency = 0.12
badge.BorderSizePixel = 0

local corner = Instance.new("UICorner")
corner.CornerRadius = UDim.new(0, 10)
corner.Parent = badge

local label = Instance.new("TextLabel")
label.Name = "CoinsLabel"
label.Size = UDim2.fromScale(1, 1)
label.BackgroundTransparency = 1
label.Font = Enum.Font.GothamBold
label.TextSize = 18
label.TextColor3 = Color3.fromRGB(255, 221, 87)
label.Text = "Coins: 0"
label.Parent = badge

badge.Parent = screenGui
screenGui.Parent = playerGui

local function pulse()
\tlocal grow = TweenService:Create(
\t\tbadge,
\t\tTweenInfo.new(0.12, Enum.EasingStyle.Quad, Enum.EasingDirection.Out),
\t\t{ Size = UDim2.fromOffset(192, 48) }
\t)
\tlocal shrink = TweenService:Create(
\t\tbadge,
\t\tTweenInfo.new(0.16, Enum.EasingStyle.Quad, Enum.EasingDirection.In),
\t\t{ Size = UDim2.fromOffset(180, 44) }
\t)
\tgrow:Play()
\tgrow.Completed:Connect(function()
\t\tshrink:Play()
\tend)
end

task.spawn(function()
\tlocal leaderstats = player:WaitForChild("leaderstats", 15)
\tlocal coins = leaderstats and leaderstats:WaitForChild("Coins", 15) :: IntValue?
\tif not coins then
\t\treturn
\tend

\tlocal function render(value: number)
\t\tlabel.Text = "Coins: " .. tostring(value)
\t\tpulse()
\tend

\trender(coins.Value)
\tcoins.Changed:Connect(render)
end)
`,
  },

  module_service: {
    name: 'module_service',
    title: 'Typed Shared ModuleScript',
    scriptType: 'ModuleScript',
    recommendedParent: 'ReplicatedStorage',
    recommendedFile: 'src/shared/GameService.luau',
    description: 'Clean OOP/Service ModuleScript with Luau type exports.',
    build: ({ name = 'GameService' } = {}) => {
      const mod = sanitizeIdentifier(name, 'GameService');
      return `--!strict
-- Shared ModuleScript: ${mod}

export type ${mod}Config = {
\tDebug: boolean,
\tVersion: string,
}

local ${mod} = {}
${mod}.__index = ${mod}

${mod}.Config = {
\tDebug = false,
\tVersion = "1.0.0",
} :: ${mod}Config

function ${mod}.new(initialState: { [string]: any }?)
\tlocal self = setmetatable({
\t\t_state = initialState or {},
\t}, ${mod})
\treturn self
end

function ${mod}:Get(key: string): any
\treturn self._state[key]
end

function ${mod}:Set(key: string, value: any)
\tself._state[key] = value
end

return ${mod}
`;
    },
  },

  inventory: {
    name: 'inventory',
    title: 'Stackable Inventory ModuleScript',
    scriptType: 'ModuleScript',
    recommendedParent: 'ReplicatedStorage',
    recommendedFile: 'src/shared/Inventory.luau',
    description: 'Reusable stackable item inventory with add, remove, count, and serialize helpers.',
    build: () => `--!strict
-- Stackable Inventory ModuleScript

export type InventorySnapshot = { [string]: number }

local Inventory = {}
Inventory.__index = Inventory

export type InventoryInstance = typeof(setmetatable({} :: {
\t_items: { [string]: number },
\t_maxSlots: number,
}, Inventory))

function Inventory.new(maxSlots: number?): InventoryInstance
\tlocal self = setmetatable({
\t\t_items = {} :: { [string]: number },
\t\t_maxSlots = maxSlots or 30,
\t}, Inventory)
\treturn self
end

function Inventory:CountSlots(): number
\tlocal n = 0
\tfor _ in pairs(self._items) do
\t\tn += 1
\tend
\treturn n
end

function Inventory:Add(itemId: string, quantity: number?): boolean
\tlocal amount = math.floor(quantity or 1)
\tif amount <= 0 then
\t\treturn false
\tend
\tif not self._items[itemId] and self:CountSlots() >= self._maxSlots then
\t\treturn false
\tend
\tself._items[itemId] = (self._items[itemId] or 0) + amount
\treturn true
end

function Inventory:Remove(itemId: string, quantity: number?): boolean
\tlocal amount = math.floor(quantity or 1)
\tlocal current = self._items[itemId] or 0
\tif amount <= 0 or current < amount then
\t\treturn false
\tend
\tlocal nextVal = current - amount
\tself._items[itemId] = if nextVal > 0 then nextVal else nil
\treturn true
end

function Inventory:GetCount(itemId: string): number
\treturn self._items[itemId] or 0
end

function Inventory:Serialize(): InventorySnapshot
\tlocal copy: InventorySnapshot = {}
\tfor k, v in pairs(self._items) do
\t\tcopy[k] = v
\tend
\treturn copy
end

return Inventory
`,
  },

  animation_controller: {
    name: 'animation_controller',
    title: 'Animator State & IK Controller (LocalScript)',
    scriptType: 'LocalScript',
    recommendedParent: 'StarterCharacterScripts',
    recommendedFile: 'src/client/AnimationController.client.luau',
    description: 'Modern Animator-based animation state machine with smooth cross-fades, AnimationTrack cache, marker hooks, and optional IKControl.',
    build: ({ name = 'CharacterAnimController' } = {}) => `--!strict
-- ${name}: Modern Animator playback (never deprecated Humanoid:LoadAnimation)
local character = script.Parent :: Model
local humanoid = character:WaitForChild("Humanoid") :: Humanoid
local animator = humanoid:FindFirstChildOfClass("Animator")
if not animator then
\tlocal created = Instance.new("Animator")
\tcreated.Parent = humanoid
\tanimator = created
end

local activeAnimator = animator :: Animator
local tracks: { [string]: AnimationTrack } = {}
local currentState = ""

local function registerTrack(stateName: string, animationId: string, priority: Enum.AnimationPriority, looped: boolean)
\tif animationId == "" then
\t\treturn
\tend
\tlocal anim = Instance.new("Animation")
\tanim.Name = stateName
\tanim.AnimationId = animationId
\tlocal track = activeAnimator:LoadAnimation(anim)
\ttrack.Priority = priority
\ttrack.Looped = looped
\ttrack:GetMarkerReachedSignal("Footstep"):Connect(function(param: string)
\t\tprint("[Anim] Footstep marker:", param)
\tend)
\ttracks[stateName] = track
end

local function playState(nextState: string, fadeTime: number?)
\tif currentState == nextState then
\t\treturn
\tend
\tlocal fade = fadeTime or 0.15
\tlocal prevTrack = tracks[currentState]
\tif prevTrack and prevTrack.IsPlaying then
\t\tprevTrack:Stop(fade)
\tend
\tcurrentState = nextState
\tlocal nextTrack = tracks[nextState]
\tif nextTrack then
\t\tnextTrack:Play(fade)
\tend
end

-- Replace rbxassetid://0 with uploaded animation IDs or Studio local hashes
registerTrack("Idle", "rbxassetid://0", Enum.AnimationPriority.Idle, true)
registerTrack("Run", "rbxassetid://0", Enum.AnimationPriority.Movement, true)
registerTrack("Jump", "rbxassetid://0", Enum.AnimationPriority.Movement, false)

humanoid.Running:Connect(function(speed: number)
\tif speed > 0.5 then
\t\tplayState("Run", 0.15)
\telse
\t\tplayState("Idle", 0.2)
\tend
end)

humanoid.Jumping:Connect(function(active: boolean)
\tif active then
\t\tplayState("Jump", 0.08)
\tend
end)

playState("Idle", 0.1)
`,
  },

  combat_system: {
    name: 'combat_system',
    title: 'Server-Authoritative Melee Combo Combat (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/CombatServer.server.luau',
    description: 'Validated combo RemoteEvent with server cooldowns, OverlapParams hitbox, hit-debounce, and knockback via LinearVelocity.',
    build: ({ name = 'CombatServer' } = {}) => `--!strict
-- ${name}: Exploit-safe server melee combat with OverlapParams hitboxes
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local remotes = ReplicatedStorage:FindFirstChild("Remotes")
if not remotes then
\tremotes = Instance.new("Folder")
\tremotes.Name = "Remotes"
\tremotes.Parent = ReplicatedStorage
end

local attackRemote = remotes:FindFirstChild("CombatAttack") :: RemoteEvent
if not attackRemote then
\tattackRemote = Instance.new("RemoteEvent")
\tattackRemote.Name = "CombatAttack"
\tattackRemote.Parent = remotes
end

local COMBO_DAMAGE: { [number]: number } = {
\t[1] = 12,
\t[2] = 16,
\t[3] = 28,
}
local COOLDOWN_SEC = 0.35
local RESET_SEC = 1.4
local lastSwing: { [number]: number } = {}
local comboIndex: { [number]: number } = {}

local function applyKnockback(targetRoot: BasePart, direction: Vector3, strength: number)
\tlocal att = Instance.new("Attachment")
\tatt.Parent = targetRoot
\tlocal lv = Instance.new("LinearVelocity")
\tlv.Attachment0 = att
\tlv.MaxForce = 50000
\tlv.VectorVelocity = direction.Unit * strength + Vector3.new(0, 12, 0)
\tlv.Parent = targetRoot
\ttask.delay(0.16, function()
\t\tlv:Destroy()
\t\tatt:Destroy()
\tend)
end

attackRemote.OnServerEvent:Connect(function(player: Player, action: unknown)
\tif typeof(action) ~= "string" or action ~= "swing" then
\t\treturn
\tend
\tlocal now = os.clock()
\tlocal prev = lastSwing[player.UserId] or 0
\tif (now - prev) < COOLDOWN_SEC then
\t\treturn
\tend
\tlocal step = if (now - prev) <= RESET_SEC then ((comboIndex[player.UserId] or 0) % 3) + 1 else 1
\tlastSwing[player.UserId] = now
\tcomboIndex[player.UserId] = step

\tlocal char = player.Character
\tlocal root = char and char:FindFirstChild("HumanoidRootPart") :: BasePart?
\tlocal hum = char and char:FindFirstChildOfClass("Humanoid")
\tif not char or not root or not hum or hum.Health <= 0 then
\t\treturn
\tend

\tlocal params = OverlapParams.new()
\tparams.FilterType = Enum.RaycastFilterType.Exclude
\tparams.FilterDescendantsInstances = { char }

\tlocal hitBox = root.CFrame * CFrame.new(0, 0, -4.5)
\tlocal hits = workspace:GetPartBoundsInBox(hitBox, Vector3.new(6, 5, 7), params)
\tlocal seen: { [Humanoid]: boolean } = {}
\tlocal dmg = COMBO_DAMAGE[step] or 12

\tfor _, part in ipairs(hits) do
\t\tlocal targetModel = part:FindFirstAncestorOfClass("Model")
\t\tlocal targetHum = targetModel and targetModel:FindFirstChildOfClass("Humanoid")
\t\tlocal targetRoot = targetModel and targetModel:FindFirstChild("HumanoidRootPart") :: BasePart?
\t\tif targetHum and targetHum.Health > 0 and not seen[targetHum] then
\t\t\tseen[targetHum] = true
\t\t\ttargetHum:TakeDamage(dmg)
\t\t\tif targetRoot and step == 3 then
\t\t\t\tapplyKnockback(targetRoot, root.CFrame.LookVector, 42)
\t\t\tend
\t\tend
\tend
end)

Players.PlayerRemoving:Connect(function(player: Player)
\tlastSwing[player.UserId] = nil
\tcomboIndex[player.UserId] = nil
end)
`,
  },

  ragdoll_system: {
    name: 'ragdoll_system',
    title: 'BallSocketConstraint Ragdoll ModuleScript',
    scriptType: 'ModuleScript',
    recommendedParent: 'ReplicatedStorage',
    recommendedFile: 'src/shared/RagdollService.luau',
    description: 'Cleanly converts Motor6D rigs into physical BallSocketConstraint ragdolls and recovers without losing C0/C1 bindings.',
    build: () => `--!strict
-- RagdollService: Reversible Motor6D <-> BallSocketConstraint ragdoll
local RagdollService = {}

local function getOrCreateRagdollConstraint(motor: Motor6D): BallSocketConstraint?
\tlocal p0 = motor.Part0
\tlocal p1 = motor.Part1
\tif not p0 or not p1 then
\t\treturn nil
\tend
\tlocal existing = p0:FindFirstChild("Ragdoll_" .. motor.Name)
\tif existing and existing:IsA("BallSocketConstraint") then
\t\treturn existing
\tend
\tlocal a0 = Instance.new("Attachment")
\ta0.Name = motor.Name .. "_RagdollA0"
\ta0.CFrame = motor.C0
\ta0.Parent = p0

\tlocal a1 = Instance.new("Attachment")
\ta1.Name = motor.Name .. "_RagdollA1"
\ta1.CFrame = motor.C1
\ta1.Parent = p1

\tlocal bsc = Instance.new("BallSocketConstraint")
\tbsc.Name = "Ragdoll_" .. motor.Name
\tbsc.Attachment0 = a0
\tbsc.Attachment1 = a1
\tbsc.LimitsEnabled = true
\tbsc.UpperAngle = 70
\tbsc.TwistLimitsEnabled = true
\tbsc.TwistLowerAngle = -35
\tbsc.TwistUpperAngle = 35
\tbsc.Enabled = false
\tbsc.Parent = p0

\tlocal noCol = Instance.new("NoCollisionConstraint")
\tnoCol.Name = "NoCol_" .. motor.Name
\tnoCol.Part0 = p0
\tnoCol.Part1 = p1
\tnoCol.Parent = p0
\treturn bsc
end

function RagdollService.SetEnabled(character: Model, enabled: boolean)
\tlocal humanoid = character:FindFirstChildOfClass("Humanoid")
\tif humanoid then
\t\thumanoid.PlatformStand = enabled
\t\thumanoid.AutoRotate = not enabled
\tend
\tfor _, desc in ipairs(character:GetDescendants()) do
\t\tif desc:IsA("Motor6D") and desc.Name ~= "Root" and desc.Name ~= "RootJoint" then
\t\t\tlocal bsc = getOrCreateRagdollConstraint(desc)
\t\t\tif bsc then
\t\t\t\tbsc.Enabled = enabled
\t\t\tend
\t\t\tdesc.Enabled = not enabled
\t\tend
\tend
end

return RagdollService
`,
  },

  camera_controller: {
    name: 'camera_controller',
    title: 'Smooth Shoulder Camera & Shake (LocalScript)',
    scriptType: 'LocalScript',
    recommendedParent: 'StarterPlayerScripts',
    recommendedFile: 'src/client/CameraController.client.luau',
    description: 'Exponentially damped over-the-shoulder offset, raycast anti-clipping, and trauma-based camera shake.',
    build: () => `--!strict
-- CameraController: Smooth shoulder offset with damped trauma shake
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local player = Players.LocalPlayer
local camera = workspace.CurrentCamera
local trauma = 0
local SHOULDER_OFFSET = Vector3.new(1.75, 0.45, 0)

local function addTrauma(amount: number)
\ttrauma = math.clamp(trauma + amount, 0, 1)
end

RunService:BindToRenderStep("SmoothShoulderCam", Enum.RenderPriority.Camera.Value + 1, function(dt: number)
\tif not camera then
\t\treturn
\tend
\tlocal char = player.Character
\tlocal humanoid = char and char:FindFirstChildOfClass("Humanoid")
\tif not humanoid then
\t\treturn
\tend

\thumanoid.CameraOffset = humanoid.CameraOffset:Lerp(SHOULDER_OFFSET, math.min(1, dt * 8))

\tif trauma > 0.001 then
\t\tlocal shake = trauma * trauma
\t\tlocal t = os.clock() * 28
\t\tlocal ox = math.sin(t * 1.3) * 0.4 * shake
\t\tlocal oy = math.cos(t * 1.7) * 0.4 * shake
\t\tcamera.CFrame = camera.CFrame * CFrame.new(ox, oy, 0)
\t\ttrauma = math.max(0, trauma - dt * 1.8)
\tend
end)

_G.AddCameraTrauma = addTrauma
`,
  },

  dialogue_quest: {
    name: 'dialogue_quest',
    title: 'Typed Dialogue & Quest State ModuleScript',
    scriptType: 'ModuleScript',
    recommendedParent: 'ReplicatedStorage',
    recommendedFile: 'src/shared/QuestSystem.luau',
    description: 'Branching NPC dialogue definitions and deterministic quest state transitions.',
    build: () => `--!strict
-- QuestSystem: Branching dialogue & deterministic quest progress tracker
export type QuestStatus = "locked" | "active" | "ready" | "completed"

export type QuestDef = {
\tId: string,
\tTitle: string,
\tGoalCount: number,
\tRewardCoins: number,
}

export type QuestState = {
\tStatus: QuestStatus,
\tProgress: number,
}

local QuestSystem = {}
QuestSystem.__index = QuestSystem

local DEFINITIONS: { [string]: QuestDef } = {
\tslime_hunt = { Id = "slime_hunt", Title = "Defeat 5 Slimes", GoalCount = 5, RewardCoins = 150 },
}

function QuestSystem.GetDefinition(questId: string): QuestDef?
\treturn DEFINITIONS[questId]
end

function QuestSystem.Start(states: { [string]: QuestState }, questId: string): boolean
\tif not DEFINITIONS[questId] then
\t\treturn false
\tend
\tlocal current = states[questId]
\tif current and current.Status ~= "locked" then
\t\treturn false
\tend
\tstates[questId] = { Status = "active", Progress = 0 }
\treturn true
end

function QuestSystem.Advance(states: { [string]: QuestState }, questId: string, delta: number): QuestState?
\tlocal def = DEFINITIONS[questId]
\tlocal state = states[questId]
\tif not def or not state or state.Status ~= "active" or delta <= 0 then
\t\treturn state
\tend
\tstate.Progress = math.min(def.GoalCount, state.Progress + math.floor(delta))
\tif state.Progress >= def.GoalCount then
\t\tstate.Status = "ready"
\tend
\treturn state
end

function QuestSystem.Complete(states: { [string]: QuestState }, questId: string): number
\tlocal def = DEFINITIONS[questId]
\tlocal state = states[questId]
\tif not def or not state or state.Status ~= "ready" then
\t\treturn 0
\tend
\tstate.Status = "completed"
\treturn def.RewardCoins
end

return QuestSystem
`,
  },

  round_manager: {
    name: 'round_manager',
    title: 'Match / Round State Machine (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/RoundManager.server.luau',
    description: 'Explicit Intermission -> Playing -> Results round loop broadcasting state via ReplicatedStorage Attributes.',
    build: () => `--!strict
-- RoundManager: Explicit match state machine with Attribute replication
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")

type RoundPhase = "Intermission" | "Playing" | "Results"

local INTERMISSION_SEC = 10
local ROUND_SEC = 60
local RESULTS_SEC = 6
local MIN_PLAYERS = 1

local function publishState(phase: RoundPhase, timeLeft: number)
\tReplicatedStorage:SetAttribute("RoundPhase", phase)
\tReplicatedStorage:SetAttribute("RoundTimeLeft", timeLeft)
end

local function countdown(phase: RoundPhase, seconds: number)
\tfor remaining = seconds, 1, -1 do
\t\tpublishState(phase, remaining)
\t\ttask.wait(1)
\tend
end

task.spawn(function()
\twhile true do
\t\tif #Players:GetPlayers() < MIN_PLAYERS then
\t\t\tpublishState("Intermission", 0)
\t\t\ttask.wait(1)
\t\t\tcontinue
\t\tend
\t\tcountdown("Intermission", INTERMISSION_SEC)
\t\tcountdown("Playing", ROUND_SEC)
\t\tcountdown("Results", RESULTS_SEC)
\tend
end)
`,
  },

  vfx_replication: {
    name: 'vfx_replication',
    title: 'Server-to-Client VFX Broadcast Service (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/VfxReplication.server.luau',
    description: 'Lightweight RemoteEvent VFX replication sending only effect type, position, and validated scale to nearby clients.',
    build: () => `--!strict
-- VfxReplication: Lightweight server-authoritative VFX broadcast
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")

local remotes = ReplicatedStorage:FindFirstChild("Remotes")
if not remotes then
\tremotes = Instance.new("Folder")
\tremotes.Name = "Remotes"
\tremotes.Parent = ReplicatedStorage
end

local vfxRemote = remotes:FindFirstChild("PlayVfx") :: RemoteEvent
if not vfxRemote then
\tvfxRemote = Instance.new("RemoteEvent")
\tvfxRemote.Name = "PlayVfx"
\tvfxRemote.Parent = remotes
end

local MAX_RANGE = 220

local function broadcastVfx(effectName: string, position: Vector3, scale: number?)
\tlocal finalScale = math.clamp(scale or 1, 0.2, 5)
\tfor _, player in ipairs(Players:GetPlayers()) do
\t\tlocal char = player.Character
\t\tlocal root = char and char:FindFirstChild("HumanoidRootPart") :: BasePart?
\t\tif root and (root.Position - position).Magnitude <= MAX_RANGE then
\t\t\tvfxRemote:FireClient(player, effectName, position, finalScale)
\t\tend
\tend
end

vfxRemote.OnServerEvent:Connect(function(player: Player, effectName: unknown, position: unknown)
\tif typeof(effectName) ~= "string" or typeof(position) ~= "Vector3" then
\t\treturn
\tend
\tlocal char = player.Character
\tlocal root = char and char:FindFirstChild("HumanoidRootPart") :: BasePart?
\tif not root or (root.Position - position).Magnitude > 40 then
\t\treturn
\tend
\tbroadcastVfx(effectName, position, 1)
end)
`,
  },

  sound_manager: {
    name: 'sound_manager',
    title: 'Pooled Sound & Spatial Audio ModuleScript',
    scriptType: 'ModuleScript',
    recommendedParent: 'ReplicatedStorage',
    recommendedFile: 'src/shared/SoundManager.luau',
    description: 'Clean SoundGroup-backed SFX/BGM playback with automatic cleanup and optional pitch jitter.',
    build: () => `--!strict
-- SoundManager: Spatial & UI audio helper with SoundService SoundGroups
local SoundService = game:GetService("SoundService")

local SoundManager = {}

local function getGroup(groupName: string): SoundGroup
\tlocal existing = SoundService:FindFirstChild(groupName)
\tif existing and existing:IsA("SoundGroup") then
\t\treturn existing
\tend
\tlocal group = Instance.new("SoundGroup")
\tgroup.Name = groupName
\tgroup.Volume = 1
\tgroup.Parent = SoundService
\treturn group
end

function SoundManager.PlayOneShot(soundId: string, parent: Instance?, volume: number?, pitchJitter: number?)
\tlocal sound = Instance.new("Sound")
\tsound.SoundId = soundId
\tsound.Volume = math.clamp(volume or 0.7, 0, 2)
\tsound.SoundGroup = getGroup("SFX")
\tif pitchJitter and pitchJitter > 0 then
\t\tsound.PlaybackSpeed = 1 + (math.random() * 2 - 1) * pitchJitter
\tend
\tsound.Parent = parent or SoundService
\tsound.Ended:Connect(function()
\t\tsound:Destroy()
\tend)
\tsound:Play()
\ttask.delay(15, function()
\t\tif sound.Parent then
\t\t\tsound:Destroy()
\t\tend
\tend)
end

return SoundManager
`,
  },

  monetization_receipt: {
    name: 'monetization_receipt',
    title: 'Authoritative ProcessReceipt & GamePass Manager (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/MonetizationManager.server.luau',
    description: 'Single MarketplaceService.ProcessReceipt handler with DataStore UpdateAsync PurchaseId idempotency, NotProcessedYet retry safety, GamePass pcall check, and AnalyticsService economy tracking.',
    build: ({ name = 'PurchaseHistory_v1' } = {}) => {
      const storeName = String(name).replace(/"/g, '');
      return `--!strict
-- Single authoritative ProcessReceipt handler with PurchaseId idempotency
local MarketplaceService = game:GetService("MarketplaceService")
local DataStoreService = game:GetService("DataStoreService")
local AnalyticsService = game:GetService("AnalyticsService")
local Players = game:GetService("Players")

local purchaseStore = DataStoreService:GetDataStore("${storeName}")

export type ProductHandler = (player: Player, receiptInfo: { [string]: any }) -> boolean

local PRODUCT_HANDLERS: { [number]: ProductHandler } = {
\t[100001] = function(player: Player, _receiptInfo: { [string]: any }): boolean
\t\tlocal leaderstats = player:FindFirstChild("leaderstats")
\t\tlocal coins = leaderstats and leaderstats:FindFirstChild("Coins")
\t\tif coins and coins:IsA("IntValue") then
\t\t\tcoins.Value += 100
\t\t\tpcall(function()
\t\t\t\tAnalyticsService:LogEconomyEvent(
\t\t\t\t\tplayer,
\t\t\t\t\tEnum.AnalyticsEconomyFlowType.Source,
\t\t\t\t\t"Coins",
\t\t\t\t\t100,
\t\t\t\t\tcoins.Value,
\t\t\t\t\tEnum.AnalyticsEconomyTransactionType.IAP.Name,
\t\t\t\t\t"CoinsPack100"
\t\t\t\t)
\t\t\tend)
\t\t\treturn true
\t\tend
\t\treturn false
\tend,
}

local function checkGamePassOwned(player: Player, gamePassId: number): boolean
\tlocal ok, owns = pcall(function()
\t\treturn MarketplaceService:UserOwnsGamePassAsync(player.UserId, gamePassId)
\tend)
\treturn ok and owns == true
end

MarketplaceService.ProcessReceipt = function(receiptInfo)
\tlocal purchaseId = receiptInfo.PurchaseId
\tlocal receiptKey = "Receipt_" .. tostring(purchaseId)
\tlocal player = Players:GetPlayerByUserId(receiptInfo.PlayerId)
\tif not player then
\t\treturn Enum.ProductPurchaseDecision.NotProcessedYet
\tend

\tlocal okCheck, alreadyGranted = pcall(function()
\t\treturn purchaseStore:GetAsync(receiptKey)
\tend)
\tif not okCheck then
\t\treturn Enum.ProductPurchaseDecision.NotProcessedYet
\tend
\tif alreadyGranted == true then
\t\treturn Enum.ProductPurchaseDecision.PurchaseGranted
\tend

\tlocal handler = PRODUCT_HANDLERS[receiptInfo.ProductId]
\tif not handler then
\t\twarn("[Monetization] Unregistered ProductId:", receiptInfo.ProductId)
\t\treturn Enum.ProductPurchaseDecision.NotProcessedYet
\tend

\tlocal grantedOk, grantedResult = pcall(handler, player, receiptInfo)
\tif not grantedOk or grantedResult ~= true then
\t\treturn Enum.ProductPurchaseDecision.NotProcessedYet
\tend

\tlocal savedOk = pcall(function()
\t\tpurchaseStore:UpdateAsync(receiptKey, function()
\t\t\treturn true
\t\tend)
\t\treturn true
\tend)
\tif not savedOk then
\t\treturn Enum.ProductPurchaseDecision.NotProcessedYet
\tend
\treturn Enum.ProductPurchaseDecision.PurchaseGranted
end

Players.PlayerAdded:Connect(function(player: Player)
\tif checkGamePassOwned(player, 200001) then
\t\tplayer:SetAttribute("OwnsVIP", true)
\tend
end)
`;
    },
  },

  policy_compliance: {
    name: 'policy_compliance',
    title: 'PolicyService & Paid Random Items Compliance (ModuleScript)',
    scriptType: 'ModuleScript',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/PolicyCompliance.luau',
    description: 'Server-side PolicyService cache, ArePaidRandomItemsRestricted gate, external link guard, and exact 100% odds table validator.',
    build: () => `--!strict
-- Server-side PolicyService gate and Paid Random Items odds validator
local PolicyService = game:GetService("PolicyService")
local Players = game:GetService("Players")

export type OddsEntry = {
\titem: string,
\tpercent: number,
}

export type PolicySnapshot = {
\tArePaidRandomItemsRestricted: boolean,
\tIsPaidItemTradingAllowed: boolean,
\tAllowedExternalLinkReferences: { string },
}

local PolicyCompliance = {}
local cache: { [number]: PolicySnapshot } = {}

function PolicyCompliance.getPolicy(player: Player): PolicySnapshot
\tlocal cached = cache[player.UserId]
\tif cached then
\t\treturn cached
\tend
\tlocal ok, info = pcall(function()
\t\treturn PolicyService:GetPolicyInfoForPlayerAsync(player)
\tend)
\tif not ok or typeof(info) ~= "table" then
\t\t-- Fail-closed on restricted features when PolicyService cannot be queried
\t\treturn {
\t\t\tArePaidRandomItemsRestricted = true,
\t\t\tIsPaidItemTradingAllowed = false,
\t\t\tAllowedExternalLinkReferences = {},
\t\t}
\tend
\tlocal snapshot: PolicySnapshot = {
\t\tArePaidRandomItemsRestricted = info.ArePaidRandomItemsRestricted == true,
\t\tIsPaidItemTradingAllowed = info.IsPaidItemTradingAllowed == true,
\t\tAllowedExternalLinkReferences = if typeof(info.AllowedExternalLinkReferences) == "table" then info.AllowedExternalLinkReferences else {},
\t}
\tcache[player.UserId] = snapshot
\treturn snapshot
end

function PolicyCompliance.canPurchaseRandomItem(player: Player): boolean
\treturn not PolicyCompliance.getPolicy(player).ArePaidRandomItemsRestricted
end

function PolicyCompliance.validateOddsTable(entries: { OddsEntry }): (boolean, number)
\tlocal total = 0
\tfor _, entry in ipairs(entries) do
\t\tif typeof(entry.percent) ~= "number" or entry.percent <= 0 then
\t\t\treturn false, total
\t\tend
\t\ttotal += entry.percent
\tend
\treturn math.abs(total - 100) <= 1e-4, total
end

Players.PlayerRemoving:Connect(function(player: Player)
\tcache[player.UserId] = nil
end)

return PolicyCompliance
`,
  },

  analytics_funnel: {
    name: 'analytics_funnel',
    title: 'AnalyticsService Onboarding & Progression Funnel (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/AnalyticsFunnel.server.luau',
    description: 'Server-only AnalyticsService onboarding funnel (contiguous steps 1..4, <=50 char names) with per-player dedup and progression tracking.',
    build: () => `--!strict
-- Server-only AnalyticsService onboarding funnel with deduplication
local AnalyticsService = game:GetService("AnalyticsService")
local Players = game:GetService("Players")

local sentSteps: { [number]: { [number]: boolean } } = {}

local function logOnboardingStep(player: Player, step: number, stepName: string)
\tif step < 1 or step > 100 or #stepName == 0 or #stepName > 50 then
\t\treturn
\tend
\tlocal bucket = sentSteps[player.UserId]
\tif not bucket then
\t\tbucket = {}
\t\tsentSteps[player.UserId] = bucket
\tend
\tif bucket[step] then
\t\treturn
\tend
\tbucket[step] = true
\tpcall(function()
\t\tAnalyticsService:LogOnboardingFunnelStepEvent(player, step, stepName)
\tend)
end

local function onPlayerAdded(player: Player)
\tlogOnboardingStep(player, 1, "JoinExperience")
\tplayer.CharacterAdded:Once(function()
\t\tlogOnboardingStep(player, 2, "SpawnCharacter")
\tend)
\tplayer:GetAttributeChangedSignal("TutorialStarted"):Connect(function()
\t\tif player:GetAttribute("TutorialStarted") == true then
\t\t\tlogOnboardingStep(player, 3, "StartTutorial")
\t\tend
\tend)
\tplayer:GetAttributeChangedSignal("TutorialCompleted"):Connect(function()
\t\tif player:GetAttribute("TutorialCompleted") == true then
\t\t\tlogOnboardingStep(player, 4, "CompleteTutorial")
\t\t\tpcall(function()
\t\t\t\tAnalyticsService:LogProgressionEvent(
\t\t\t\t\tplayer,
\t\t\t\t\t"Onboarding",
\t\t\t\t\tEnum.AnalyticsProgressionStatus.Complete,
\t\t\t\t\t1,
\t\t\t\t\t"Tutorial"
\t\t\t\t)
\t\t\tend)
\t\tend
\tend)
end

Players.PlayerAdded:Connect(onPlayerAdded)
Players.PlayerRemoving:Connect(function(player: Player)
\tsentSteps[player.UserId] = nil
end)
for _, player in ipairs(Players:GetPlayers()) do
\ttask.spawn(onPlayerAdded, player)
end
`,
  },

  textchat_modern: {
    name: 'textchat_modern',
    title: 'Modern TextChatService Setup (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/TextChatSetup.server.luau',
    description: 'Modern TextChatService custom TextChatCommand and role attribute setup without deprecated Chat APIs.',
    build: () => `--!strict
-- Modern TextChatService command setup (zero legacy Chat API usage)
local TextChatService = game:GetService("TextChatService")
local Players = game:GetService("Players")

local commandsFolder = TextChatService:FindFirstChild("CustomCommands")
if not commandsFolder then
\tlocal folder = Instance.new("Folder")
\tfolder.Name = "CustomCommands"
\tfolder.Parent = TextChatService
\tcommandsFolder = folder
end

local existingHelp = commandsFolder:FindFirstChild("HelpCommand")
if not existingHelp then
\tlocal helpCmd = Instance.new("TextChatCommand")
\thelpCmd.Name = "HelpCommand"
\thelpCmd.PrimaryAlias = "/help"
\thelpCmd.SecondaryAlias = "/guide"
\thelpCmd.Triggered:Connect(function(textSource: TextSource, _rawText: string)
\t\tlocal player = Players:GetPlayerByUserId(textSource.UserId)
\t\tif player then
\t\t\tplayer:SetAttribute("LastHelpAt", os.time())
\t\tend
\tend)
\thelpCmd.Parent = commandsFolder
end

Players.PlayerAdded:Connect(function(player: Player)
\tif player:GetAttribute("ChatRole") == nil then
\t\tplayer:SetAttribute("ChatRole", "Player")
\tend
end)
`,
  },

  memorystore_leaderboard: {
    name: 'memorystore_leaderboard',
    title: 'MemoryStoreService Live Leaderboard (Server Script)',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: 'src/server/LiveLeaderboard.server.luau',
    description: 'pcall-protected MemoryStoreService SortedMap global live leaderboard with TTL expiry and safe fallback.',
    build: ({ name = 'GlobalScore_v1' } = {}) => {
      const mapName = String(name).replace(/"/g, '');
      return `--!strict
-- Cross-server MemoryStoreService SortedMap live leaderboard
local MemoryStoreService = game:GetService("MemoryStoreService")
local Players = game:GetService("Players")

local TTL_SECONDS = 3600
local scoreMap = MemoryStoreService:GetSortedMap("${mapName}")

local function pushScore(player: Player, score: number)
\tlocal key = "U_" .. tostring(player.UserId)
\tlocal ok, err = pcall(function()
\t\tscoreMap:SetAsync(key, score, TTL_SECONDS)
\t\treturn true
\tend)
\tif not ok then
\t\twarn("[LiveLeaderboard] SetAsync failed for", player.Name, err)
\tend
end

local function fetchTopEntries(count: number): { { key: string, value: any } }
\tlocal ok, items = pcall(function()
\t\treturn scoreMap:GetRangeAsync(Enum.SortDirection.Descending, math.clamp(count, 1, 100))
\tend)
\tif ok and typeof(items) == "table" then
\t\treturn items
\tend
\treturn {}
end

Players.PlayerRemoving:Connect(function(player: Player)
\tlocal leaderstats = player:FindFirstChild("leaderstats")
\tlocal coins = leaderstats and leaderstats:FindFirstChild("Coins")
\tif coins and coins:IsA("IntValue") then
\t\tpushScore(player, coins.Value)
\tend
end)

task.spawn(function()
\twhile true do
\t\tlocal top = fetchTopEntries(10)
\t\tworkspace:SetAttribute("LiveLeaderboardCount", #top)
\t\ttask.wait(60)
\tend
end)
`;
    },
  },
};

const API_REFERENCE = [
  {
    topic: 'services',
    keywords: ['service', 'getservice', 'players', 'replicatedstorage', 'serverscriptservice', 'workspace', 'runservice', 'tweenservice', 'userinputservice'],
    title: 'Core Roblox Services & Placement',
    summary: 'Always access services via game:GetService("ServiceName"). Place server-only logic in ServerScriptService, private templates in ServerStorage, shared modules/remotes in ReplicatedStorage, and client scripts in StarterPlayerScripts or StarterGui.',
    examples: [
      'local Players = game:GetService("Players")',
      'local ReplicatedStorage = game:GetService("ReplicatedStorage")',
      'local RunService = game:GetService("RunService")',
      'local TweenService = game:GetService("TweenService")',
    ],
  },
  {
    topic: 'client-server',
    keywords: ['remote', 'remoteevent', 'remotefunction', 'client', 'server', 'exploit', 'security', 'replication', 'filtering'],
    title: 'Client-Server Boundary & Anti-Exploit Rules',
    summary: 'Roblox enforces FilteringEnabled: client changes do not replicate to the server. Put RemoteEvents/RemoteFunctions in ReplicatedStorage. OnServerEvent ALWAYS receives (player, ...args). Never trust client prices, damage, or positions — validate typeof(), ranges, ownership, and per-player cooldowns on the server.',
    examples: [
      '-- Client: remote:FireServer("Buy", "sword")',
      '-- Server: remote.OnServerEvent:Connect(function(player, action, itemId) if typeof(action) ~= "string" then return end end)',
    ],
  },
  {
    topic: 'task-library',
    keywords: ['task', 'wait', 'spawn', 'delay', 'defer', 'async', 'coroutine', 'thread'],
    title: 'Modern Luau task Library',
    summary: 'Always use task.wait(), task.spawn(), task.delay(), task.defer(), and task.cancel() instead of deprecated wait(), spawn(), and delay(). task.* runs on the modern 60Hz scheduler without throttling glitches.',
    examples: [
      'task.wait(0.5)',
      'local thread = task.delay(3, function() print("done") end)',
      'task.cancel(thread)',
    ],
  },
  {
    topic: 'datastore',
    keywords: ['datastore', 'save', 'load', 'persistence', 'pcall', 'updateasync', 'bindtoclose'],
    title: 'DataStoreService Best Practices',
    summary: 'Only call DataStoreService from Server Scripts. Always wrap GetAsync/SetAsync/UpdateAsync in pcall() with retries. Prefer UpdateAsync over SetAsync to avoid clobbering concurrent writes, save in Players.PlayerRemoving, and flush saves in game:BindToClose().',
    examples: [
      'local ok, data = pcall(function() return store:GetAsync("Player_" .. player.UserId) end)',
    ],
  },
  {
    topic: 'tween',
    keywords: ['tween', 'tweenservice', 'animation', 'ui', 'easing', 'smooth'],
    title: 'TweenService Smooth Animation',
    summary: 'Use TweenService:Create(instance, TweenInfo.new(duration, style, direction), goalTable) to animate UI (Position, Size, Transparency) or BasePart CFrame/Color smoothly without manual loops.',
    examples: [
      'TweenService:Create(part, TweenInfo.new(0.5, Enum.EasingStyle.Quad), { Transparency = 1 }):Play()',
    ],
  },
  {
    topic: 'physics',
    keywords: ['physics', 'velocity', 'linearvelocity', 'alignposition', 'raycast', 'overlap', 'cframe', 'vector3', 'pivotto'],
    title: 'Modern Physics, Spatial Queries & CFrame',
    summary: 'Use LinearVelocity, AlignPosition, AlignOrientation, and VectorForce instead of legacy BodyMovers. Move Models with model:PivotTo(cframe). Use workspace:Raycast(origin, direction, raycastParams) and workspace:GetPartBoundsInBox() for fast hitboxes.',
    examples: [
      'local result = workspace:Raycast(origin, dir * 50, params)',
      'model:PivotTo(CFrame.new(0, 10, 0))',
    ],
  },
  {
    topic: 'luau-types',
    keywords: ['luau', 'type', 'strict', 'export', 'syntax', 'if', 'interpolation', 'class', 'oop'],
    title: 'Modern Luau Language Features',
    summary: 'Start files with --!strict for type checking. Luau supports type aliases, export type, inline if-expressions (`local x = if cond then a else b`), compound operators (`+=`, `-=`, `..=`), string interpolation (`` `Coins: {coins}` ``), and generalized iteration (`for k, v in tbl do`).',
    examples: [
      '--!strict',
      'export type Item = { Name: string, Price: number }',
      'local label = if count > 0 then `Items: {count}` else "Empty"',
    ],
  },
  {
    topic: 'collectionservice',
    keywords: ['tag', 'collectionservice', 'killbrick', 'coin', 'pickup', 'reusable'],
    title: 'CollectionService Tag-Driven Architecture',
    summary: 'Instead of duplicating one Script inside 100 coins or kill bricks, tag parts with CollectionService (e.g. "KillBrick") and handle all tagged instances from ONE central Server Script using GetTagged() + GetInstanceAddedSignal().',
    examples: [
      'for _, part in ipairs(CollectionService:GetTagged("KillBrick")) do bindKillBrick(part) end',
      'CollectionService:GetInstanceAddedSignal("KillBrick"):Connect(bindKillBrick)',
    ],
  },
  {
    topic: 'rigging',
    keywords: ['rig', 'rigging', 'motor6d', 'bone', 'skinned', 'r15', 'r6', 'attachment', 'c0', 'c1'],
    title: 'Motor6D & Skinned Mesh Bone Rigging',
    summary: 'Rigid rigs (R15/R6/Mecha/Quadruped) connect BaseParts with Motor6D satisfying exact rest-pose closure: C0 = Part0.CFrame:Inverse() * JointWorld and C1 = Part1.CFrame:Inverse() * JointWorld. Organic skinned meshes nest Bone instances inside a MeshPart and animate via AnimationController + Animator.',
    examples: [
      'motor.C0 = part0.CFrame:Inverse() * jointCFrame',
      'motor.C1 = part1.CFrame:Inverse() * jointCFrame',
    ],
  },
  {
    topic: 'animation',
    keywords: ['animation', 'animator', 'keyframe', 'keyframesequence', 'pose', 'marker', 'priority', 'loadanimation'],
    title: 'Animator Playback & KeyframeSequence',
    summary: 'Always load animations through Animator:LoadAnimation() inside a Humanoid or AnimationController (Humanoid:LoadAnimation is deprecated). KeyframeSequence stores discrete Pose trees with EasingStyle, EasingDirection, and KeyframeMarker events. Preview locally in Studio using AnimationClipProvider:RegisterAnimationClip() for both CurveAnimation and KeyframeSequence (replaces deprecated KeyframeSequenceProvider:RegisterKeyframeSequence()).',
    examples: [
      'local animator = humanoid:WaitForChild("Animator") :: Animator',
      'local track = animator:LoadAnimation(animation)',
      'track:GetMarkerReachedSignal("HitboxOn"):Connect(onHitbox)',
    ],
  },
  {
    topic: 'curve-animation',
    keywords: ['curve', 'curveanimation', 'floatcurve', 'floatcurvekey', 'vector3curve', 'eulerrotationcurve', 'spline'],
    title: 'CurveAnimation & FloatCurveKey Tracks',
    summary: 'CurveAnimation mirrors Motor6D/Bone hierarchies with Folders containing Vector3Curve ("Position") and EulerRotationCurve ("Rotation") backed by FloatCurve channels. Populate keys cleanly with FloatCurveKey.new(time, value, Enum.KeyInterpolationMode.Cubic) and FloatCurve:SetKeys().',
    examples: [
      'local fc = Instance.new("FloatCurve")',
      'fc:SetKeys({ FloatCurveKey.new(0, 0, Enum.KeyInterpolationMode.Cubic), FloatCurveKey.new(0.5, 1.2, Enum.KeyInterpolationMode.Cubic) })',
    ],
  },
  {
    topic: 'ik-control',
    keywords: ['ik', 'ikcontrol', 'chainroot', 'endeffector', 'pole', 'smoothtime', 'lookat', 'inverse kinematics'],
    title: 'Procedural IKControl (2-Bone, Position, LookAt)',
    summary: 'Parent IKControl to a Humanoid or AnimationController containing an Animator. Set Type (Enum.IKControlType.Transform/Position/Rotation/LookAt), ChainRoot (strict ancestor), EndEffector, Target, optional Pole, and SmoothTime (default 0.05s critically damped spring).',
    examples: [
      'local ik = Instance.new("IKControl")',
      'ik.Type = Enum.IKControlType.Position',
      'ik.ChainRoot = character.LeftUpperLeg',
      'ik.EndEffector = character.LeftFoot',
      'ik.Target = targetAttachment',
      'ik.Parent = humanoid',
    ],
  },
  {
    topic: 'constraints',
    keywords: ['constraint', 'ballsocket', 'hinge', 'spring', 'prismatic', 'weld', 'ragdoll', 'collisiongroup', 'nocollision'],
    title: 'Physics Constraints, Ragdoll & Collision Groups',
    summary: 'Use BallSocketConstraint (with LimitsEnabled & TwistLimitsEnabled) plus NoCollisionConstraint for clean Motor6D ragdolls. For CollisionGroups use workspace:RegisterCollisionGroup(), workspace:CollisionGroupSetCollidable(), and BasePart.CollisionGroup (legacy PhysicsService group APIs are deprecated).',
    examples: [
      'workspace:RegisterCollisionGroup("Debris")',
      'workspace:CollisionGroupSetCollidable("Debris", "Players", false)',
    ],
  },
  {
    topic: 'terrain-lighting',
    keywords: ['terrain', 'lighting', 'atmosphere', 'sky', 'bloom', 'colorcorrection', 'depthoffield', 'sunrays', 'fillblock'],
    title: 'Terrain Voxel Fill & Atmospheric Lighting',
    summary: 'Author smooth terrain procedurally with workspace.Terrain:FillBlock/FillBall/FillCylinder/FillWedge(cframe/center, dims, Enum.Material.*). Combine Lighting (Technology, ClockTime, Brightness) with Atmosphere, Sky, BloomEffect, ColorCorrectionEffect, DepthOfFieldEffect, and SunRaysEffect.',
    examples: [
      'workspace.Terrain:FillBlock(CFrame.new(0, 0, 0), Vector3.new(64, 8, 64), Enum.Material.Grass)',
    ],
  },
  {
    topic: 'vfx-audio',
    keywords: ['vfx', 'particle', 'particleemitter', 'beam', 'trail', 'highlight', 'light', 'sound', 'soundgroup', 'audio'],
    title: 'VFX (Particles/Beams/Trails/Lights) & Spatial Audio',
    summary: 'Configure ParticleEmitter with NumberSequence Size/Transparency and ColorSequence. Wire Beam and Trail between two Attachments. Route Sound instances through SoundService SoundGroups for volume buses and clean up one-shots via sound.Ended.',
    examples: [
      'emitter.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 1), NumberSequenceKeypoint.new(1, 0) })',
    ],
  },
  {
    topic: 'ui-layout',
    keywords: ['gui', 'screengui', 'billboardgui', 'surfacegui', 'uicorner', 'uistroke', 'uilistlayout', 'uigridlayout', 'uipadding'],
    title: 'Declarative ScreenGui & Responsive Layout',
    summary: 'Use UDim2 scale-first layouts with UIListLayout/UIGridLayout, UIPadding, UIAspectRatioConstraint, UICorner, UIStroke, and UIGradient. Always build UI trees before setting ScreenGui.Parent to minimize layout recalculation.',
    examples: [
      'local corner = Instance.new("UICorner")',
      'corner.CornerRadius = UDim.new(0, 10)',
      'corner.Parent = frame',
    ],
  },
  {
    topic: 'blender-3d-assets',
    keywords: ['blender', 'rust-blender-mcp', '3d', 'asset', 'mesh', 'meshpart', 'fbx', 'glb', 'gltf', 'surfaceappearance', 'pbr', 'uv', 'modeling'],
    title: '3D Asset Pipeline with Rust Blender MCP (EL4CTEO/rust-blender-mcp)',
    summary: 'Recommended keyless 3D asset companion for Roblox Studio MCP. Install via `npm install -g @el4cteo/rust-blender-mcp` (or `cargo install rust-blender-mcp`), install the Blender 4.2+ extension (`rust-blender-mcp install`), and run `rust-blender-mcp serve --exec off`. Author meshes/UVs/materials with `mesh_edit`/`nodes`, validate topology with `check(profile=game)`, visually inspect via 4-angle `look`, export FBX/GLB, import into Roblox Studio as MeshPart/Skinned Bone Rig + SurfaceAppearance PBR, and finalize with `rig_build_blueprint` + `anim_generate` + `certify_artifact`.',
    examples: [
      'npm install -g @el4cteo/rust-blender-mcp && rust-blender-mcp install && rust-blender-mcp doctor',
      'npm run setup:blender',
    ],
  },
  {
    topic: 'monetization',
    keywords: ['monetization', 'processreceipt', 'marketplaceservice', 'developer product', 'gamepass', 'subscription', 'purchase', 'iap', 'robux', 'economy'],
    title: 'Monetization: ProcessReceipt, GamePasses & Subscriptions (2026 Official Docs)',
    summary: 'Define MarketplaceService.ProcessReceipt strictly once on the server (ServerScriptService). Persist receiptInfo.PurchaseId via DataStore UpdateAsync for idempotency; return Enum.ProductPurchaseDecision.PurchaseGranted only after durable save, and NotProcessedYet when the player is absent or DataStore fails. Never grant Developer Products inside PromptProductPurchaseFinished. Wrap UserOwnsGamePassAsync in pcall().',
    examples: [
      'MarketplaceService.ProcessReceipt = function(receiptInfo) ... return Enum.ProductPurchaseDecision.PurchaseGranted end',
      'local ok, owns = pcall(function() return MarketplaceService:UserOwnsGamePassAsync(player.UserId, passId) end)',
    ],
  },
  {
    topic: 'analytics',
    keywords: ['analytics', 'analyticsservice', 'funnel', 'onboarding', 'progression', 'economy', 'telemetry', 'kpi', 'retention'],
    title: 'AnalyticsService Funnels, Economy & Progression (2026 Official Docs)',
    summary: 'Fire AnalyticsService events strictly from Server Scripts (never LocalScripts). Onboarding funnel steps via LogOnboardingFunnelStepEvent(player, step, stepName) must be contiguous integers 1..100 with concise stepName <= 50 characters. Pair with LogEconomyEvent and LogProgressionEvent for Creator Hub live-ops dashboards.',
    examples: [
      'AnalyticsService:LogOnboardingFunnelStepEvent(player, 1, "JoinExperience")',
      'AnalyticsService:LogProgressionEvent(player, "Onboarding", Enum.AnalyticsProgressionStatus.Complete, 1, "Tutorial")',
    ],
  },
  {
    topic: 'policy-compliance',
    keywords: ['policy', 'policyservice', 'paid random', 'lootbox', 'gacha', 'odds', 'compliance', 'maturity', 'rating', 'restricted', 'external link'],
    title: 'PolicyService & Paid Random Items Compliance (2026 Official Docs)',
    summary: 'Query PolicyService:GetPolicyInfoForPlayerAsync(player) on the server wrapped in pcall() and fail closed on error. For Paid Random Items (eggs, crates, spin wheels), enforce policyInfo.ArePaidRandomItemsRestricted server-side and disclose exact numerical odds summing to 100% before purchase. Complete the Creator Hub Maturity & Compliance questionnaire before public launch.',
    examples: [
      'local ok, info = pcall(function() return PolicyService:GetPolicyInfoForPlayerAsync(player) end)',
      'if not ok or info.ArePaidRandomItemsRestricted then return false end',
    ],
  },
  {
    topic: 'open-cloud',
    keywords: ['open cloud', 'opencloud', 'publish', 'rbxl', 'rbxlx', 'luau execution', 'restart servers', 'messagingservice', 'universe', 'v2', 'api key', 'ci'],
    title: 'Open Cloud v1/v2 Publishing, Luau Execution & LiveOps (2026 Official Docs)',
    summary: 'Authenticate via x-api-key header ($ROBLOX_OPEN_CLOUD_API_KEY) with minimal scopes. Place Publishing: POST https://apis.roblox.com/universes/v1/{universeId}/places/{placeId}/versions?versionType=Published|Saved (scopes: universe:publish / universe-places:write; watch Team Create conflicts). Headless Luau Execution v2: POST /cloud/v2/universes/{u}/places/{p}/luau-execution-session-tasks (up to 5m, 10 concurrent/place, scope: luau-execution-sessions:write). LiveOps: POST /cloud/v2/universes/{u}:restartServers, :publishMessage (topic<=80 chars, msg<=1024 bytes), Developer Products v2, DataStores & MemoryStores.',
    examples: [
      'POST https://apis.roblox.com/universes/v1/{universeId}/places/{placeId}/versions?versionType=Published',
      'POST https://apis.roblox.com/cloud/v2/universes/{universeId}/places/{placeId}/luau-execution-session-tasks',
    ],
  },
  {
    topic: 'textchat-audio',
    keywords: ['textchat', 'textchatservice', 'chat', 'legacychat', 'audio', 'audiodeviceoutput', 'audioplayer', 'wire', 'buffer', 'vector'],
    title: 'Modern TextChatService, Audio API & Luau Buffer/Vector (2026 Official Docs)',
    summary: 'Migrate all experiences off deprecated Chat / LegacyChatService to TextChatService (TextChatCommand, TextChannel). Prefer modular Audio API nodes (AudioPlayer, AudioEmitter, AudioListener, AudioDeviceOutput connected via Wire) for spatial/voice routing. Use Luau buffer and vector types (plus --!native where appropriate) for compact networking serialization.',
    examples: [
      'local TextChatService = game:GetService("TextChatService")',
      'local buf = buffer.create(16)',
    ],
  },
  {
    topic: 'release-publishing',
    keywords: ['release', 'launch', 'publish', 'ship', 'checklist', 'streaming', 'streamingenabled', 'memory', 'budget', 'localization', 'creator hub', 'ship game'],
    title: 'One-Stop Production Release & Launch Checklist (2026 Official Docs)',
    summary: 'Before publishing: (1) pass release_audit_project (single ProcessReceipt, DataStore BindToClose + load guard, RemoteEvent contract graph, PolicyService + 100% odds, contiguous AnalyticsService funnel, StreamingEnabled & memory budget <=600MB mobile), (2) test on real low-end mobile devices (not only Studio emulator), (3) complete Creator Hub Content Ratings / Maturity & Compliance questionnaire, icon/thumbnail/localization table, and (4) publish via opencloud_publish_place or Studio Publish and verify live logs.',
    examples: [
      'release_audit_project({ workspaceRoot: ".", strictNoPlaceholders: true, requirePublishReady: true })',
      'opencloud_publish_place({ universeId: "...", placeId: "...", filePath: "build/game.rbxl", versionType: "Published", execute: false })',
    ],
  },
];

function listTemplates() {
  return Object.values(TEMPLATES).map((t) => ({
    template: t.name,
    title: t.title,
    scriptType: t.scriptType,
    recommendedParent: t.recommendedParent,
    recommendedFile: t.recommendedFile,
    description: t.description,
  }));
}

function generateLuauScript({ template, name, scriptType, description, stats } = {}) {
  if (template && TEMPLATES[template]) {
    const def = TEMPLATES[template];
    return {
      ok: true,
      template: def.name,
      scriptType: scriptType || def.scriptType,
      recommendedParent: def.recommendedParent,
      recommendedFile: def.recommendedFile,
      source: def.build({ name, stats }),
    };
  }

  const kind = scriptType || 'Script';
  const safeName = sanitizeIdentifier(name, kind === 'ModuleScript' ? 'CustomModule' : 'MainScript');
  const docLine = description ? `-- ${String(description).replace(/\r?\n/g, ' ')}\n` : '';

  if (kind === 'ModuleScript') {
    return {
      ok: true,
      template: 'custom_module',
      scriptType: 'ModuleScript',
      recommendedParent: 'ReplicatedStorage',
      recommendedFile: `src/shared/${safeName}.luau`,
      source: `--!strict\n${docLine}local ${safeName} = {}\n\nfunction ${safeName}.init()\n\t-- Add module logic here\nend\n\nreturn ${safeName}\n`,
    };
  }

  if (kind === 'LocalScript') {
    return {
      ok: true,
      template: 'custom_local',
      scriptType: 'LocalScript',
      recommendedParent: 'StarterPlayerScripts',
      recommendedFile: `src/client/${safeName}.client.luau`,
      source: `--!strict\n${docLine}local Players = game:GetService("Players")\nlocal ReplicatedStorage = game:GetService("ReplicatedStorage")\n\nlocal player = Players.LocalPlayer\nprint("[${safeName}] Client initialized for", player.Name)\n`,
    };
  }

  return {
    ok: true,
    template: 'custom_server',
    scriptType: 'Script',
    recommendedParent: 'ServerScriptService',
    recommendedFile: `src/server/${safeName}.server.luau`,
    source: `--!strict\n${docLine}local Players = game:GetService("Players")\nlocal ReplicatedStorage = game:GetService("ReplicatedStorage")\n\nPlayers.PlayerAdded:Connect(function(player: Player)\n\tprint("[${safeName}] Player joined:", player.Name)\nend)\n`,
  };
}

function lookupApiReference(query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    return {
      ok: true,
      topics: API_REFERENCE.map((item) => ({ topic: item.topic, title: item.title })),
      entries: API_REFERENCE,
    };
  }
  const terms = q.split(/\s+/).filter(Boolean);
  const scored = API_REFERENCE.map((entry) => {
    const haystack = `${entry.topic} ${entry.title} ${entry.summary} ${entry.keywords.join(' ')}`.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (entry.topic === term) score += 5;
      if (entry.keywords.includes(term)) score += 3;
      if (haystack.includes(term)) score += 1;
    }
    return { entry, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.entry);

  return {
    ok: true,
    query: q,
    matches: scored.length > 0 ? scored : API_REFERENCE,
    matchedExactly: scored.length > 0,
  };
}

module.exports = {
  TEMPLATES,
  listTemplates,
  generateLuauScript,
  lookupApiReference,
};
