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
}

local DEFAULT_DATA: PlayerProfile = {
\tCoins = 0,
\tLevel = 1,
\tXP = 0,
}

local playerStore = DataStoreService:GetDataStore("${storeName}")
local sessionData: { [number]: PlayerProfile } = {}

local function cloneDefaults(): PlayerProfile
\treturn {
\t\tCoins = DEFAULT_DATA.Coins,
\t\tLevel = DEFAULT_DATA.Level,
\t\tXP = DEFAULT_DATA.XP,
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
\tif ok and typeof(saved) == "table" then
\t\tprofile.Coins = if typeof(saved.Coins) == "number" then saved.Coins else profile.Coins
\t\tprofile.Level = if typeof(saved.Level) == "number" then saved.Level else profile.Level
\t\tprofile.XP = if typeof(saved.XP) == "number" then saved.XP else profile.XP
\telseif not ok then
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
\tif not profile then
\t\treturn
\tend
\tlocal key = "Player_" .. tostring(player.UserId)
\tlocal ok, err = retryAsync(3, function()
\t\tplayerStore:UpdateAsync(key, function()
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
