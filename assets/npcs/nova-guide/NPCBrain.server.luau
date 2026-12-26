--!strict
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

type NpcState = "Idle" | "Patrol" | "Greet" | "Celebrate"

local npc = script.Parent :: Model
local hrp = npc:WaitForChild("HumanoidRootPart") :: BasePart
local head = npc:WaitForChild("Head") :: BasePart
local upperTorso = npc:WaitForChild("UpperTorso") :: BasePart
local humanoid = npc:WaitForChild("Humanoid") :: Humanoid

local prompt = upperTorso:FindFirstChild("InteractPrompt") :: ProximityPrompt?
local nameplate = head:FindFirstChild("NameplateGui") :: BillboardGui?
local speechLabel: TextLabel? = nil
if nameplate then
	local card = nameplate:FindFirstChild("Card")
	if card then
		local lbl = card:FindFirstChild("SpeechLabel")
		if lbl and lbl:IsA("TextLabel") then
			speechLabel = lbl
		end
	end
end

local accessories = npc:FindFirstChild("Accessories")
local swordSparks: ParticleEmitter? = nil
local swordTrail: Trail? = nil
if accessories then
	local bladeTip = accessories:FindFirstChild("SwordBladeTip")
	if bladeTip then
		local em = bladeTip:FindFirstChildOfClass("ParticleEmitter")
		if em then
			swordSparks = em
		end
	end
	local bladeCore = accessories:FindFirstChild("SwordBladeCore")
	if bladeCore then
		local tr = bladeCore:FindFirstChildOfClass("Trail")
		if tr then
			swordTrail = tr
		end
	end
end

local DIALOGUE_LINES: { string } = {
	"오브를 연속 수집해 피버를 열어봐!",
	"E 키를 누르면 6초간 이동 가속 버프!",
	"중앙 스파이어의 잭팟을 노려봐!",
	"점프 패드로 아레나 외곽까지 순식간에 이동!",
}

local restC0: { [string]: CFrame } = {}
local motors: { [string]: Motor6D } = {}
for _, desc in npc:GetDescendants() do
	if desc:IsA("Motor6D") then
		motors[desc.Name] = desc
		restC0[desc.Name] = desc.C0
	end
end

local homePos = hrp.Position
local patrolOffsets: { Vector3 } = {
	Vector3.new(0, 0, 0),
	Vector3.new(3.2, 0, -2.4),
	Vector3.new(4.4, 0, 1.8),
	Vector3.new(1.4, 0, 3.2),
}

local function buildSafeWaypoint(offset: Vector3): Vector3
	local candidate = homePos + offset
	local planar = Vector3.new(candidate.X, 0, candidate.Z)
	if planar.Magnitude < 10.5 then
		local dir = if planar.Magnitude > 0.05 then planar.Unit else Vector3.new(0, 0, 1)
		return Vector3.new(dir.X * 10.5, homePos.Y, dir.Z * 10.5)
	end
	return candidate
end

local state: NpcState = "Idle"
local stateEnteredAt = os.clock()
local patrolIndex = 1
local dialogueIndex = 0
local boostCooldowns: { [number]: number } = {}
local currentYaw = 0
local currentPitch = 0

local function setState(nextState: NpcState, now: number)
	if state ~= nextState then
		state = nextState
		stateEnteredAt = now
	end
end

local function setJointOffset(name: string, cfOffset: CFrame)
	local m = motors[name]
	local base = restC0[name]
	if m and base then
		m.C0 = base * cfOffset
	end
end

local function findNearestPlayer(maxDist: number): (Player?, BasePart?, number)
	local bestPlayer: Player? = nil
	local bestHrp: BasePart? = nil
	local bestDist = maxDist
	for _, plr in Players:GetPlayers() do
		local char = plr.Character
		local pHrp = if char then char:FindFirstChild("HumanoidRootPart") else nil
		if pHrp and pHrp:IsA("BasePart") then
			local d = (pHrp.Position - hrp.Position).Magnitude
			if d < bestDist then
				bestDist = d
				bestPlayer = plr
				bestHrp = pHrp
			end
		end
	end
	return bestPlayer, bestHrp, bestDist
end

if prompt then
	prompt.Triggered:Connect(function(player: Player)
		local now = os.clock()
		dialogueIndex = (dialogueIndex % #DIALOGUE_LINES) + 1
		if speechLabel then
			speechLabel.Text = DIALOGUE_LINES[dialogueIndex]
		end
		setState("Celebrate", now)
		if swordTrail then
			swordTrail.Enabled = true
		end
		if swordSparks then
			swordSparks:Emit(24)
		end
		local lastBoost = boostCooldowns[player.UserId] or -100
		if now - lastBoost >= 10.0 then
			boostCooldowns[player.UserId] = now
			local char = player.Character
			local pHum = if char then char:FindFirstChildOfClass("Humanoid") else nil
			if pHum then
				local prevSpeed = pHum.WalkSpeed
				local boosted = math.clamp(prevSpeed + 8, 16, 36)
				pHum.WalkSpeed = boosted
				task.delay(6.0, function()
					if pHum.Parent and pHum.WalkSpeed == boosted then
						pHum.WalkSpeed = prevSpeed
					end
				end)
			end
		end
	end)
end

RunService.Heartbeat:Connect(function(dt: number)
	local now = os.clock()
	local elapsed = now - stateEnteredAt
	local _nearestPlr, nearestHrp, nearestDist = findNearestPlayer(18.0)

	if state == "Celebrate" then
		if elapsed >= 1.8 then
			if swordTrail then
				swordTrail.Enabled = false
			end
			setState(if nearestDist <= 12.0 then "Greet" else "Idle", now)
		end
	elseif state == "Greet" then
		if nearestDist > 13.5 then
			setState("Idle", now)
		end
	elseif state == "Idle" then
		if nearestDist <= 12.0 then
			setState("Greet", now)
		elseif elapsed >= 3.5 then
			patrolIndex = (patrolIndex % #patrolOffsets) + 1
			humanoid:MoveTo(buildSafeWaypoint(patrolOffsets[patrolIndex]))
			setState("Patrol", now)
		end
	elseif state == "Patrol" then
		if nearestDist <= 12.0 then
			humanoid:MoveTo(hrp.Position)
			setState("Greet", now)
		elseif elapsed >= 4.5 then
			setState("Idle", now)
		end
	end

	local targetYaw = 0
	local targetPitch = 0
	if nearestHrp then
		local localPos = upperTorso.CFrame:PointToObjectSpace(nearestHrp.Position)
		targetYaw = math.clamp(math.atan2(-localPos.X, -localPos.Z), -math.rad(55), math.rad(55))
		local horiz = math.max(0.1, math.sqrt(localPos.X * localPos.X + localPos.Z * localPos.Z))
		targetPitch = math.clamp(math.atan2(localPos.Y - 0.6, horiz), -math.rad(25), math.rad(25))
	end
	local blend = math.clamp(dt * 8, 0, 1)
	currentYaw += (targetYaw - currentYaw) * blend
	currentPitch += (targetPitch - currentPitch) * blend

	local breath = math.sin(now * 2.2)
	setJointOffset("Neck", CFrame.Angles(currentPitch + breath * 0.03, currentYaw, 0))

	if state == "Celebrate" then
		local hop = math.abs(math.sin(elapsed * 8.0)) * 0.35
		local slash = math.sin(elapsed * 10.5) * 0.95
		setJointOffset("Root", CFrame.new(0, hop, 0))
		setJointOffset("Waist", CFrame.Angles(0.1, math.sin(elapsed * 5.2) * 0.28, 0))
		setJointOffset("RightShoulder", CFrame.Angles(1.55 + slash, -0.35 * slash, 0.55))
		setJointOffset("RightElbow", CFrame.Angles(0.32, 0, 0))
		setJointOffset("RightWrist", CFrame.Angles(-0.18, 0, 0))
		setJointOffset("LeftShoulder", CFrame.Angles(0.65, 0, -0.32))
		setJointOffset("LeftElbow", CFrame.Angles(0.45, 0, 0))
		setJointOffset("LeftHip", CFrame.identity)
		setJointOffset("RightHip", CFrame.identity)
		setJointOffset("LeftKnee", CFrame.identity)
		setJointOffset("RightKnee", CFrame.identity)
	elseif state == "Greet" then
		local salute = math.sin(now * 2.5) * 0.08
		setJointOffset("Root", CFrame.new(0, breath * 0.03, 0))
		setJointOffset("Waist", CFrame.Angles(0.05 + 0.03 * breath, -0.1, 0))
		setJointOffset("LeftShoulder", CFrame.Angles(0.14, 0, -0.12))
		setJointOffset("LeftElbow", CFrame.Angles(0.24, 0, 0))
		setJointOffset("RightShoulder", CFrame.Angles(1.25 + salute, 0.2, 0.3))
		setJointOffset("RightElbow", CFrame.Angles(0.68, 0, 0))
		setJointOffset("RightWrist", CFrame.Angles(0.12, 0, 0))
		setJointOffset("LeftHip", CFrame.identity)
		setJointOffset("RightHip", CFrame.identity)
		setJointOffset("LeftKnee", CFrame.identity)
		setJointOffset("RightKnee", CFrame.identity)
	elseif state == "Patrol" then
		local stride = math.sin(now * 7.2)
		local bob = math.abs(stride) * 0.08
		setJointOffset("Root", CFrame.new(0, bob, 0))
		setJointOffset("Waist", CFrame.Angles(-0.04, -stride * 0.1, 0))
		setJointOffset("LeftHip", CFrame.Angles(stride * 0.55, 0, 0))
		setJointOffset("LeftKnee", CFrame.Angles(-math.max(0, -math.cos(now * 7.2)) * 0.65, 0, 0))
		setJointOffset("RightHip", CFrame.Angles(-stride * 0.55, 0, 0))
		setJointOffset("RightKnee", CFrame.Angles(-math.max(0, math.cos(now * 7.2)) * 0.65, 0, 0))
		setJointOffset("LeftShoulder", CFrame.Angles(-stride * 0.45, 0, -0.08))
		setJointOffset("LeftElbow", CFrame.Angles(0.28, 0, 0))
		setJointOffset("RightShoulder", CFrame.Angles(0.3 + stride * 0.18, 0, 0.24))
		setJointOffset("RightElbow", CFrame.Angles(0.46, 0, 0))
		setJointOffset("RightWrist", CFrame.identity)
	else
		setJointOffset("Root", CFrame.new(0, breath * 0.035, 0))
		setJointOffset("Waist", CFrame.Angles(breath * 0.03, -0.08, 0))
		setJointOffset("LeftShoulder", CFrame.Angles(0.08 + 0.04 * breath, 0, -0.14))
		setJointOffset("LeftElbow", CFrame.Angles(0.22, 0, 0))
		setJointOffset("RightShoulder", CFrame.Angles(0.38 + 0.05 * breath, 0, 0.22))
		setJointOffset("RightElbow", CFrame.Angles(0.55, 0, 0))
		setJointOffset("RightWrist", CFrame.identity)
		setJointOffset("LeftHip", CFrame.identity)
		setJointOffset("RightHip", CFrame.identity)
		setJointOffset("LeftKnee", CFrame.identity)
		setJointOffset("RightKnee", CFrame.identity)
	end
end)
