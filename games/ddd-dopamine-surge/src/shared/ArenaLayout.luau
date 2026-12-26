--!strict
export type JumpPadDef = {
	id: number,
	name: string,
	x: number,
	y: number,
	z: number,
	radius: number,
}

export type OrbDef = {
	id: number,
	x: number,
	y: number,
	z: number,
	radius: number,
	visualTier: string,
}

export type MstEdge = {
	from: number,
	to: number,
	dist: number,
}

local ArenaLayout = {}

ArenaLayout.ArenaConfig = {
	ARENA_RADIUS = 72,
	SPIRE_CLEAR_RADIUS = 13,
	ORB_COUNT = 24,
	ORB_RADIUS = 2,
	MIN_SEPARATION = 4,
	MAX_CHAIN_STEP = 26,
	GROUND_Y = 0,
}

ArenaLayout.Spire = {
	x = 0,
	y = 0,
	z = 0,
	radius = 7.5,
}

ArenaLayout.JumpPads = {
	{ id = 1, name = "JumpPad_1", x = 29.6985, y = 0.5, z = 29.6985, radius = 4.5 },
	{ id = 2, name = "JumpPad_2", x = -29.6985, y = 0.5, z = 29.6985, radius = 4.5 },
	{ id = 3, name = "JumpPad_3", x = -29.6985, y = 0.5, z = -29.6985, radius = 4.5 },
	{ id = 4, name = "JumpPad_4", x = 29.6985, y = 0.5, z = -29.6985, radius = 4.5 },
} :: { JumpPadDef }

ArenaLayout.Orbs = {
	{ id = 1, x = 19.7947, y = 3.5, z = -3.5626, radius = 2, visualTier = "Standard" },
	{ id = 2, x = 36.2003, y = 3.8997, z = 13.5245, radius = 2, visualTier = "Standard" },
	{ id = 3, x = 57.5581, y = 3.8145, z = 23.9041, radius = 2, visualTier = "Spark" },
	{ id = 4, x = 11.5834, y = 3.2351, z = 18.1218, radius = 2, visualTier = "Standard" },
	{ id = 5, x = 13.6769, y = 3.5731, z = 40.8324, radius = 2, visualTier = "Mega" },
	{ id = 6, x = 52.7279, y = 3.3257, z = 44.9597, radius = 2, visualTier = "Spark" },
	{ id = 7, x = -10.7128, y = 3.6326, z = 14.3172, radius = 2, visualTier = "Standard" },
	{ id = 8, x = -8.8138, y = 3.4749, z = 41.5401, radius = 2, visualTier = "Standard" },
	{ id = 9, x = 3.3823, y = 3.176, z = 60.9998, radius = 2, visualTier = "Spark" },
	{ id = 10, x = -27.147, y = 3.9, z = -2.3404, radius = 2, visualTier = "Standard" },
	{ id = 11, x = 56.1112, y = 3.5609, z = 5.0095, radius = 2, visualTier = "Mega" },
	{ id = 12, x = -43.6613, y = 3.1005, z = 13.3683, radius = 2, visualTier = "Spark" },
	{ id = 13, x = 31.948, y = 3.1229, z = -20.7523, radius = 2, visualTier = "Standard" },
	{ id = 14, x = 64.2616, y = 3.2337, z = -16.3715, radius = 2, visualTier = "Standard" },
	{ id = 15, x = 32.3281, y = 3.8665, z = 53.0364, radius = 2, visualTier = "Spark" },
	{ id = 16, x = -61.045, y = 3.8961, z = -1.7511, radius = 2, visualTier = "Standard" },
	{ id = 17, x = -25.786, y = 3.4012, z = 43.6685, radius = 2, visualTier = "Mega" },
	{ id = 18, x = -63.4679, y = 3.4127, z = 20.1769, radius = 2, visualTier = "Spark" },
	{ id = 19, x = 15.2266, y = 3.878, z = -32.6628, radius = 2, visualTier = "Standard" },
	{ id = 20, x = -44.5161, y = 3.865, z = -13.5849, radius = 2, visualTier = "Standard" },
	{ id = 21, x = -20.7768, y = 3.2861, z = -24.3194, radius = 2, visualTier = "Spark" },
	{ id = 22, x = -1.0847, y = 3.1749, z = -24.2878, radius = 2, visualTier = "Standard" },
	{ id = 23, x = -26.0504, y = 3.7141, z = -42.492, radius = 2, visualTier = "Mega" },
	{ id = 24, x = -60.694, y = 3.8994, z = -30.6641, radius = 2, visualTier = "Spark" },
} :: { OrbDef }

ArenaLayout.ReachabilityMST = {
	{ from = 1, to = 13, dist = 21.0554 },
	{ from = 13, to = 19, dist = 20.5435 },
	{ from = 19, to = 22, dist = 18.3492 },
	{ from = 22, to = 21, dist = 19.6924 },
	{ from = 21, to = 23, dist = 18.9272 },
	{ from = 21, to = 10, dist = 22.8918 },
	{ from = 10, to = 20, dist = 20.6912 },
	{ from = 20, to = 16, dist = 20.3284 },
	{ from = 16, to = 18, dist = 22.0667 },
	{ from = 18, to = 12, dist = 20.9465 },
	{ from = 1, to = 4, dist = 23.1885 },
	{ from = 4, to = 7, dist = 22.622 },
	{ from = 4, to = 5, dist = 22.8094 },
	{ from = 5, to = 15, dist = 22.2911 },
	{ from = 15, to = 6, dist = 21.9471 },
	{ from = 6, to = 3, dist = 21.6081 },
	{ from = 3, to = 11, dist = 18.9516 },
	{ from = 11, to = 2, dist = 21.6579 },
	{ from = 5, to = 8, dist = 22.502 },
	{ from = 8, to = 17, dist = 17.1053 },
	{ from = 5, to = 9, dist = 22.6464 },
	{ from = 11, to = 14, dist = 22.8841 },
	{ from = 20, to = 24, dist = 23.525 },
} :: { MstEdge }

return ArenaLayout
