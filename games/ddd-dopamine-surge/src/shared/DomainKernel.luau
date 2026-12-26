--!strict
export type TierDef = {
	id: string,
	weightBps: number,
	coinMult: number,
	color: Color3,
}

export type PlayerState = {
	coins: number,
	totalEarned: number,
	combo: number,
	pityCount: number,
	rebirths: number,
	feverUntil: number,
	lastCollectAt: number,
	lastDashAt: number,
	orbsCollected: number,
	bestCombo: number,
	jackpots: number,
	funnelStage: number,
}

export type CollectionResult = {
	tier: TierDef,
	coinsGained: number,
	combo: number,
	multiplier: number,
	pityTriggered: boolean,
	feverTriggered: boolean,
	newPityCount: number,
}

local Config = {
	TOTAL_BPS = 10000,
	BASE_ORB_COINS = 10,
	PITY_HARD_CAP = 12,
	PITY_SLOPE_BPS = 250,
	MAX_COMBO = 20,
	COMBO_STEP_BONUS = 0.25,
	FEVER_MULTIPLIER = 2,
	FEVER_THRESHOLD_COMBO = 10,
	FEVER_DURATION_SEC = 8,
	MAX_MULTIPLIER = 16,
	COMBO_WINDOW_SEC = 3.5,
	COLLECT_COOLDOWN_SEC = 0.25,
	REBIRTH_BASE_COST = 3000,
	REBIRTH_GROWTH = 1.85,
	REBIRTH_BONUS_STEP = 0.5,
	MAX_REBIRTH_BONUS = 5,
	MAX_COLLECT_DISTANCE = 16,
	DATA_VERSION = 1,
}

local Tiers: { TierDef } = {
	{ id = "Standard", weightBps = 7200, coinMult = 1, color = Color3.fromRGB(0, 229, 255) },
	{ id = "Spark", weightBps = 2000, coinMult = 2, color = Color3.fromRGB(168, 85, 247) },
	{ id = "Mega", weightBps = 650, coinMult = 5, color = Color3.fromRGB(255, 110, 199) },
	{ id = "Jackpot", weightBps = 150, coinMult = 15, color = Color3.fromRGB(255, 208, 64) },
}

local DomainKernel = {}
DomainKernel.Config = Config
DomainKernel.Tiers = Tiers

function DomainKernel.newPlayerState(): PlayerState
	return {
		coins = 0,
		totalEarned = 0,
		combo = 0,
		pityCount = 0,
		rebirths = 0,
		feverUntil = 0,
		lastCollectAt = -100,
		lastDashAt = -100,
		orbsCollected = 0,
		bestCombo = 0,
		jackpots = 0,
		funnelStage = 0,
	}
end

function DomainKernel.computeRebirthCost(rebirths: number): number
	local clamped = math.max(0, math.floor(rebirths))
	return math.floor(Config.REBIRTH_BASE_COST * (Config.REBIRTH_GROWTH ^ clamped))
end

function DomainKernel.computeRebirthBonus(rebirths: number): number
	local bonus = 1 + math.max(0, rebirths) * Config.REBIRTH_BONUS_STEP
	return math.min(Config.MAX_REBIRTH_BONUS, bonus)
end

function DomainKernel.computeEffectiveMultiplier(combo: number, isFever: boolean): number
	local c = math.max(1, math.min(Config.MAX_COMBO, combo))
	local comboMult = math.min(8, 1 + (c - 1) * Config.COMBO_STEP_BONUS)
	local feverMult = if isFever then Config.FEVER_MULTIPLIER else 1
	return math.min(Config.MAX_MULTIPLIER, comboMult * feverMult)
end

function DomainKernel.rollTierBps(rollBps: number, pityCount: number): (TierDef, boolean)
	local jackpot = Tiers[#Tiers]
	if pityCount >= Config.PITY_HARD_CAP - 1 then
		return jackpot, true
	end
	local safeRoll = math.max(0, math.min(Config.TOTAL_BPS - 1, math.floor(rollBps)))
	local boostedJackpot = math.min(Config.TOTAL_BPS, jackpot.weightBps + math.max(0, pityCount) * Config.PITY_SLOPE_BPS)
	if safeRoll < boostedJackpot then
		return jackpot, false
	end
	local remainingBps = Config.TOTAL_BPS - boostedJackpot
	local nonJackpotSum = Config.TOTAL_BPS - jackpot.weightBps
	if remainingBps <= 0 or nonJackpotSum <= 0 then
		return Tiers[1], false
	end
	local scaled = ((safeRoll - boostedJackpot) * nonJackpotSum) // remainingBps
	local acc = 0
	for i = 1, #Tiers - 1 do
		acc += Tiers[i].weightBps
		if scaled < acc then
			return Tiers[i], false
		end
	end
	return Tiers[1], false
end

function DomainKernel.applyOrbCollection(state: PlayerState, nowSec: number, rollBps: number): CollectionResult
	local withinCombo = (nowSec - state.lastCollectAt) <= Config.COMBO_WINDOW_SEC
	local nextCombo = if withinCombo then math.min(Config.MAX_COMBO, state.combo + 1) else 1
	local feverTriggered = false
	if nextCombo >= Config.FEVER_THRESHOLD_COMBO and nowSec >= state.feverUntil then
		state.feverUntil = nowSec + Config.FEVER_DURATION_SEC
		feverTriggered = true
	end
	local isFever = nowSec < state.feverUntil
	local tier, pityTriggered = DomainKernel.rollTierBps(rollBps, state.pityCount)
	local mult = DomainKernel.computeEffectiveMultiplier(nextCombo, isFever)
	local rebirthBonus = DomainKernel.computeRebirthBonus(state.rebirths)
	local coinsGained = math.floor(Config.BASE_ORB_COINS * tier.coinMult * mult * rebirthBonus + 0.5)

	state.coins += coinsGained
	state.totalEarned += coinsGained
	state.combo = nextCombo
	state.lastCollectAt = nowSec
	state.orbsCollected += 1
	if nextCombo > state.bestCombo then
		state.bestCombo = nextCombo
	end
	if tier.id == "Jackpot" then
		state.pityCount = 0
		state.jackpots += 1
	else
		state.pityCount = math.min(Config.PITY_HARD_CAP - 1, state.pityCount + 1)
	end

	return {
		tier = tier,
		coinsGained = coinsGained,
		combo = nextCombo,
		multiplier = mult,
		pityTriggered = pityTriggered,
		feverTriggered = feverTriggered,
		newPityCount = state.pityCount,
	}
end

function DomainKernel.tryRebirth(state: PlayerState): (boolean, number)
	local cost = DomainKernel.computeRebirthCost(state.rebirths)
	if state.coins < cost then
		return false, cost
	end
	state.coins = 0
	state.combo = 0
	state.pityCount = 0
	state.feverUntil = 0
	state.rebirths += 1
	return true, DomainKernel.computeRebirthCost(state.rebirths)
end

function DomainKernel.validateOrbIndex(raw: any, maxOrbs: number): number?
	if typeof(raw) ~= "number" then
		return nil
	end
	if raw ~= raw or raw == math.huge or raw == -math.huge then
		return nil
	end
	local idx = math.floor(raw)
	if idx < 1 or idx > maxOrbs then
		return nil
	end
	return idx
end

function DomainKernel.validateDashDir(raw: any): Vector3?
	if typeof(raw) ~= "Vector3" then
		return nil
	end
	local flat = Vector3.new(raw.X, 0, raw.Z)
	local mag = flat.Magnitude
	if mag ~= mag or mag < 0.05 or mag > 100 then
		return nil
	end
	return flat.Unit
end

return DomainKernel
