--!strict
local function buildNpc(parent: Instance?, spawnCFrame: CFrame?): Model
	local model = Instance.new("Model")
	model.Name = "NovaGuide"
	model.ModelStreamingMode = Enum.ModelStreamingMode.Persistent
	local parts: { [string]: BasePart } = {}

	local p_HumanoidRootPart = Instance.new("Part")
	p_HumanoidRootPart.Name = "HumanoidRootPart"
	p_HumanoidRootPart.Size = Vector3.new(2, 2, 1)
	p_HumanoidRootPart.CFrame = CFrame.new(0, 3.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_HumanoidRootPart.Material = Enum.Material.SmoothPlastic
	p_HumanoidRootPart.Color = Color3.fromRGB(163, 162, 165)
	p_HumanoidRootPart.Transparency = 1
	p_HumanoidRootPart.CanCollide = false
	p_HumanoidRootPart.Anchored = false
	p_HumanoidRootPart.TopSurface = Enum.SurfaceType.Smooth
	p_HumanoidRootPart.BottomSurface = Enum.SurfaceType.Smooth
	p_HumanoidRootPart.Parent = model
	parts["HumanoidRootPart"] = p_HumanoidRootPart
	local p_LowerTorso = Instance.new("Part")
	p_LowerTorso.Name = "LowerTorso"
	p_LowerTorso.Size = Vector3.new(1.85, 0.45, 0.96)
	p_LowerTorso.CFrame = CFrame.new(0, 2.725, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_LowerTorso.Material = Enum.Material.SmoothPlastic
	p_LowerTorso.Color = Color3.fromRGB(22, 26, 42)
	p_LowerTorso.Transparency = 0
	p_LowerTorso.CanCollide = true
	p_LowerTorso.Anchored = false
	p_LowerTorso.TopSurface = Enum.SurfaceType.Smooth
	p_LowerTorso.BottomSurface = Enum.SurfaceType.Smooth
	p_LowerTorso.Parent = model
	parts["LowerTorso"] = p_LowerTorso
	local p_UpperTorso = Instance.new("Part")
	p_UpperTorso.Name = "UpperTorso"
	p_UpperTorso.Size = Vector3.new(1.96, 1.55, 1.02)
	p_UpperTorso.CFrame = CFrame.new(0, 3.725, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_UpperTorso.Material = Enum.Material.SmoothPlastic
	p_UpperTorso.Color = Color3.fromRGB(46, 56, 88)
	p_UpperTorso.Transparency = 0
	p_UpperTorso.CanCollide = true
	p_UpperTorso.Anchored = false
	p_UpperTorso.TopSurface = Enum.SurfaceType.Smooth
	p_UpperTorso.BottomSurface = Enum.SurfaceType.Smooth
	p_UpperTorso.Parent = model
	parts["UpperTorso"] = p_UpperTorso
	local p_Head = Instance.new("Part")
	p_Head.Name = "Head"
	p_Head.Size = Vector3.new(1.26, 1.24, 1.24)
	p_Head.CFrame = CFrame.new(0, 5.16, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_Head.Material = Enum.Material.SmoothPlastic
	p_Head.Color = Color3.fromRGB(242, 206, 180)
	p_Head.Transparency = 0
	p_Head.CanCollide = true
	p_Head.Anchored = false
	p_Head.TopSurface = Enum.SurfaceType.Smooth
	p_Head.BottomSurface = Enum.SurfaceType.Smooth
	p_Head.Parent = model
	parts["Head"] = p_Head
	local p_LeftUpperArm = Instance.new("Part")
	p_LeftUpperArm.Name = "LeftUpperArm"
	p_LeftUpperArm.Size = Vector3.new(0.82, 1.06, 0.82)
	p_LeftUpperArm.CFrame = CFrame.new(-1.44, 3.95, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_LeftUpperArm.Material = Enum.Material.Fabric
	p_LeftUpperArm.Color = Color3.fromRGB(26, 32, 54)
	p_LeftUpperArm.Transparency = 0
	p_LeftUpperArm.CanCollide = true
	p_LeftUpperArm.Anchored = false
	p_LeftUpperArm.TopSurface = Enum.SurfaceType.Smooth
	p_LeftUpperArm.BottomSurface = Enum.SurfaceType.Smooth
	p_LeftUpperArm.Parent = model
	parts["LeftUpperArm"] = p_LeftUpperArm
	local p_LeftLowerArm = Instance.new("Part")
	p_LeftLowerArm.Name = "LeftLowerArm"
	p_LeftLowerArm.Size = Vector3.new(0.76, 0.98, 0.76)
	p_LeftLowerArm.CFrame = CFrame.new(-1.44, 2.93, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_LeftLowerArm.Material = Enum.Material.Fabric
	p_LeftLowerArm.Color = Color3.fromRGB(26, 32, 54)
	p_LeftLowerArm.Transparency = 0
	p_LeftLowerArm.CanCollide = true
	p_LeftLowerArm.Anchored = false
	p_LeftLowerArm.TopSurface = Enum.SurfaceType.Smooth
	p_LeftLowerArm.BottomSurface = Enum.SurfaceType.Smooth
	p_LeftLowerArm.Parent = model
	parts["LeftLowerArm"] = p_LeftLowerArm
	local p_LeftHand = Instance.new("Part")
	p_LeftHand.Name = "LeftHand"
	p_LeftHand.Size = Vector3.new(0.72, 0.34, 0.72)
	p_LeftHand.CFrame = CFrame.new(-1.44, 2.27, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_LeftHand.Material = Enum.Material.SmoothPlastic
	p_LeftHand.Color = Color3.fromRGB(32, 38, 56)
	p_LeftHand.Transparency = 0
	p_LeftHand.CanCollide = true
	p_LeftHand.Anchored = false
	p_LeftHand.TopSurface = Enum.SurfaceType.Smooth
	p_LeftHand.BottomSurface = Enum.SurfaceType.Smooth
	p_LeftHand.Parent = model
	parts["LeftHand"] = p_LeftHand
	local p_RightUpperArm = Instance.new("Part")
	p_RightUpperArm.Name = "RightUpperArm"
	p_RightUpperArm.Size = Vector3.new(0.82, 1.06, 0.82)
	p_RightUpperArm.CFrame = CFrame.new(1.44, 3.95, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_RightUpperArm.Material = Enum.Material.Fabric
	p_RightUpperArm.Color = Color3.fromRGB(26, 32, 54)
	p_RightUpperArm.Transparency = 0
	p_RightUpperArm.CanCollide = true
	p_RightUpperArm.Anchored = false
	p_RightUpperArm.TopSurface = Enum.SurfaceType.Smooth
	p_RightUpperArm.BottomSurface = Enum.SurfaceType.Smooth
	p_RightUpperArm.Parent = model
	parts["RightUpperArm"] = p_RightUpperArm
	local p_RightLowerArm = Instance.new("Part")
	p_RightLowerArm.Name = "RightLowerArm"
	p_RightLowerArm.Size = Vector3.new(0.76, 0.98, 0.76)
	p_RightLowerArm.CFrame = CFrame.new(1.44, 2.93, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_RightLowerArm.Material = Enum.Material.Fabric
	p_RightLowerArm.Color = Color3.fromRGB(26, 32, 54)
	p_RightLowerArm.Transparency = 0
	p_RightLowerArm.CanCollide = true
	p_RightLowerArm.Anchored = false
	p_RightLowerArm.TopSurface = Enum.SurfaceType.Smooth
	p_RightLowerArm.BottomSurface = Enum.SurfaceType.Smooth
	p_RightLowerArm.Parent = model
	parts["RightLowerArm"] = p_RightLowerArm
	local p_RightHand = Instance.new("Part")
	p_RightHand.Name = "RightHand"
	p_RightHand.Size = Vector3.new(0.72, 0.34, 0.72)
	p_RightHand.CFrame = CFrame.new(1.44, 2.27, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_RightHand.Material = Enum.Material.SmoothPlastic
	p_RightHand.Color = Color3.fromRGB(32, 38, 56)
	p_RightHand.Transparency = 0
	p_RightHand.CanCollide = true
	p_RightHand.Anchored = false
	p_RightHand.TopSurface = Enum.SurfaceType.Smooth
	p_RightHand.BottomSurface = Enum.SurfaceType.Smooth
	p_RightHand.Parent = model
	parts["RightHand"] = p_RightHand
	local p_LeftUpperLeg = Instance.new("Part")
	p_LeftUpperLeg.Name = "LeftUpperLeg"
	p_LeftUpperLeg.Size = Vector3.new(0.88, 1.15, 0.88)
	p_LeftUpperLeg.CFrame = CFrame.new(-0.49, 1.925, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_LeftUpperLeg.Material = Enum.Material.SmoothPlastic
	p_LeftUpperLeg.Color = Color3.fromRGB(22, 26, 42)
	p_LeftUpperLeg.Transparency = 0
	p_LeftUpperLeg.CanCollide = true
	p_LeftUpperLeg.Anchored = false
	p_LeftUpperLeg.TopSurface = Enum.SurfaceType.Smooth
	p_LeftUpperLeg.BottomSurface = Enum.SurfaceType.Smooth
	p_LeftUpperLeg.Parent = model
	parts["LeftUpperLeg"] = p_LeftUpperLeg
	local p_LeftLowerLeg = Instance.new("Part")
	p_LeftLowerLeg.Name = "LeftLowerLeg"
	p_LeftLowerLeg.Size = Vector3.new(0.8, 1, 0.8)
	p_LeftLowerLeg.CFrame = CFrame.new(-0.49, 0.85, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_LeftLowerLeg.Material = Enum.Material.SmoothPlastic
	p_LeftLowerLeg.Color = Color3.fromRGB(22, 26, 42)
	p_LeftLowerLeg.Transparency = 0
	p_LeftLowerLeg.CanCollide = true
	p_LeftLowerLeg.Anchored = false
	p_LeftLowerLeg.TopSurface = Enum.SurfaceType.Smooth
	p_LeftLowerLeg.BottomSurface = Enum.SurfaceType.Smooth
	p_LeftLowerLeg.Parent = model
	parts["LeftLowerLeg"] = p_LeftLowerLeg
	local p_LeftFoot = Instance.new("Part")
	p_LeftFoot.Name = "LeftFoot"
	p_LeftFoot.Size = Vector3.new(0.86, 0.35, 1.06)
	p_LeftFoot.CFrame = CFrame.new(-0.49, 0.175, -0.08, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_LeftFoot.Material = Enum.Material.SmoothPlastic
	p_LeftFoot.Color = Color3.fromRGB(28, 34, 52)
	p_LeftFoot.Transparency = 0
	p_LeftFoot.CanCollide = true
	p_LeftFoot.Anchored = false
	p_LeftFoot.TopSurface = Enum.SurfaceType.Smooth
	p_LeftFoot.BottomSurface = Enum.SurfaceType.Smooth
	p_LeftFoot.Parent = model
	parts["LeftFoot"] = p_LeftFoot
	local p_RightUpperLeg = Instance.new("Part")
	p_RightUpperLeg.Name = "RightUpperLeg"
	p_RightUpperLeg.Size = Vector3.new(0.88, 1.15, 0.88)
	p_RightUpperLeg.CFrame = CFrame.new(0.49, 1.925, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_RightUpperLeg.Material = Enum.Material.SmoothPlastic
	p_RightUpperLeg.Color = Color3.fromRGB(22, 26, 42)
	p_RightUpperLeg.Transparency = 0
	p_RightUpperLeg.CanCollide = true
	p_RightUpperLeg.Anchored = false
	p_RightUpperLeg.TopSurface = Enum.SurfaceType.Smooth
	p_RightUpperLeg.BottomSurface = Enum.SurfaceType.Smooth
	p_RightUpperLeg.Parent = model
	parts["RightUpperLeg"] = p_RightUpperLeg
	local p_RightLowerLeg = Instance.new("Part")
	p_RightLowerLeg.Name = "RightLowerLeg"
	p_RightLowerLeg.Size = Vector3.new(0.8, 1, 0.8)
	p_RightLowerLeg.CFrame = CFrame.new(0.49, 0.85, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_RightLowerLeg.Material = Enum.Material.SmoothPlastic
	p_RightLowerLeg.Color = Color3.fromRGB(22, 26, 42)
	p_RightLowerLeg.Transparency = 0
	p_RightLowerLeg.CanCollide = true
	p_RightLowerLeg.Anchored = false
	p_RightLowerLeg.TopSurface = Enum.SurfaceType.Smooth
	p_RightLowerLeg.BottomSurface = Enum.SurfaceType.Smooth
	p_RightLowerLeg.Parent = model
	parts["RightLowerLeg"] = p_RightLowerLeg
	local p_RightFoot = Instance.new("Part")
	p_RightFoot.Name = "RightFoot"
	p_RightFoot.Size = Vector3.new(0.86, 0.35, 1.06)
	p_RightFoot.CFrame = CFrame.new(0.49, 0.175, -0.08, 1, 0, 0, 0, 1, 0, 0, 0, 1)
	p_RightFoot.Material = Enum.Material.SmoothPlastic
	p_RightFoot.Color = Color3.fromRGB(28, 34, 52)
	p_RightFoot.Transparency = 0
	p_RightFoot.CanCollide = true
	p_RightFoot.Anchored = false
	p_RightFoot.TopSurface = Enum.SurfaceType.Smooth
	p_RightFoot.BottomSurface = Enum.SurfaceType.Smooth
	p_RightFoot.Parent = model
	parts["RightFoot"] = p_RightFoot

	model.PrimaryPart = parts["HumanoidRootPart"]
	do
		local a = Instance.new("Attachment")
		a.Name = "RootRigAttachment"
		a.CFrame = CFrame.new(0, -0.775, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["HumanoidRootPart"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RootRigAttachment"
		a.CFrame = CFrame.new(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LowerTorso"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "WaistRigAttachment"
		a.CFrame = CFrame.new(0, 0.225, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LowerTorso"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "WaistRigAttachment"
		a.CFrame = CFrame.new(0, -0.775, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["UpperTorso"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "NeckRigAttachment"
		a.CFrame = CFrame.new(0, 0.775, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["UpperTorso"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "NeckRigAttachment"
		a.CFrame = CFrame.new(0, -0.66, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["Head"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftShoulderRigAttachment"
		a.CFrame = CFrame.new(-1, 0.495, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["UpperTorso"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftShoulderRigAttachment"
		a.CFrame = CFrame.new(0.44, 0.27, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftUpperArm"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftElbowRigAttachment"
		a.CFrame = CFrame.new(0, -0.53, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftUpperArm"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftElbowRigAttachment"
		a.CFrame = CFrame.new(0, 0.49, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftLowerArm"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftWristRigAttachment"
		a.CFrame = CFrame.new(0, -0.49, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftLowerArm"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftWristRigAttachment"
		a.CFrame = CFrame.new(0, 0.17, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftHand"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightShoulderRigAttachment"
		a.CFrame = CFrame.new(1, 0.495, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["UpperTorso"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightShoulderRigAttachment"
		a.CFrame = CFrame.new(-0.44, 0.27, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightUpperArm"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightElbowRigAttachment"
		a.CFrame = CFrame.new(0, -0.53, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightUpperArm"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightElbowRigAttachment"
		a.CFrame = CFrame.new(0, 0.49, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightLowerArm"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightWristRigAttachment"
		a.CFrame = CFrame.new(0, -0.49, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightLowerArm"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightWristRigAttachment"
		a.CFrame = CFrame.new(0, 0.17, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightHand"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftHipRigAttachment"
		a.CFrame = CFrame.new(-0.49, -0.225, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LowerTorso"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftHipRigAttachment"
		a.CFrame = CFrame.new(0, 0.575, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftUpperLeg"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftKneeRigAttachment"
		a.CFrame = CFrame.new(0, -0.575, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftUpperLeg"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftKneeRigAttachment"
		a.CFrame = CFrame.new(0, 0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftLowerLeg"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftAnkleRigAttachment"
		a.CFrame = CFrame.new(0, -0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftLowerLeg"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "LeftAnkleRigAttachment"
		a.CFrame = CFrame.new(0, 0.175, 0.08, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LeftFoot"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightHipRigAttachment"
		a.CFrame = CFrame.new(0.49, -0.225, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["LowerTorso"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightHipRigAttachment"
		a.CFrame = CFrame.new(0, 0.575, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightUpperLeg"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightKneeRigAttachment"
		a.CFrame = CFrame.new(0, -0.575, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightUpperLeg"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightKneeRigAttachment"
		a.CFrame = CFrame.new(0, 0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightLowerLeg"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightAnkleRigAttachment"
		a.CFrame = CFrame.new(0, -0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightLowerLeg"]
	end
	do
		local a = Instance.new("Attachment")
		a.Name = "RightAnkleRigAttachment"
		a.CFrame = CFrame.new(0, 0.175, 0.08, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		a.Parent = parts["RightFoot"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "Root"
		m.Part0 = parts["HumanoidRootPart"]
		m.Part1 = parts["LowerTorso"]
		m.C0 = CFrame.new(0, -0.775, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["HumanoidRootPart"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "Waist"
		m.Part0 = parts["LowerTorso"]
		m.Part1 = parts["UpperTorso"]
		m.C0 = CFrame.new(0, 0.225, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, -0.775, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["LowerTorso"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "Neck"
		m.Part0 = parts["UpperTorso"]
		m.Part1 = parts["Head"]
		m.C0 = CFrame.new(0, 0.775, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, -0.66, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["UpperTorso"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "LeftShoulder"
		m.Part0 = parts["UpperTorso"]
		m.Part1 = parts["LeftUpperArm"]
		m.C0 = CFrame.new(-1, 0.495, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0.44, 0.27, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["UpperTorso"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "LeftElbow"
		m.Part0 = parts["LeftUpperArm"]
		m.Part1 = parts["LeftLowerArm"]
		m.C0 = CFrame.new(0, -0.53, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.49, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["LeftUpperArm"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "LeftWrist"
		m.Part0 = parts["LeftLowerArm"]
		m.Part1 = parts["LeftHand"]
		m.C0 = CFrame.new(0, -0.49, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.17, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["LeftLowerArm"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "RightShoulder"
		m.Part0 = parts["UpperTorso"]
		m.Part1 = parts["RightUpperArm"]
		m.C0 = CFrame.new(1, 0.495, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(-0.44, 0.27, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["UpperTorso"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "RightElbow"
		m.Part0 = parts["RightUpperArm"]
		m.Part1 = parts["RightLowerArm"]
		m.C0 = CFrame.new(0, -0.53, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.49, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["RightUpperArm"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "RightWrist"
		m.Part0 = parts["RightLowerArm"]
		m.Part1 = parts["RightHand"]
		m.C0 = CFrame.new(0, -0.49, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.17, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["RightLowerArm"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "LeftHip"
		m.Part0 = parts["LowerTorso"]
		m.Part1 = parts["LeftUpperLeg"]
		m.C0 = CFrame.new(-0.49, -0.225, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.575, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["LowerTorso"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "LeftKnee"
		m.Part0 = parts["LeftUpperLeg"]
		m.Part1 = parts["LeftLowerLeg"]
		m.C0 = CFrame.new(0, -0.575, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["LeftUpperLeg"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "LeftAnkle"
		m.Part0 = parts["LeftLowerLeg"]
		m.Part1 = parts["LeftFoot"]
		m.C0 = CFrame.new(0, -0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.175, 0.08, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["LeftLowerLeg"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "RightHip"
		m.Part0 = parts["LowerTorso"]
		m.Part1 = parts["RightUpperLeg"]
		m.C0 = CFrame.new(0.49, -0.225, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.575, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["LowerTorso"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "RightKnee"
		m.Part0 = parts["RightUpperLeg"]
		m.Part1 = parts["RightLowerLeg"]
		m.C0 = CFrame.new(0, -0.575, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["RightUpperLeg"]
	end
	do
		local m = Instance.new("Motor6D")
		m.Name = "RightAnkle"
		m.Part0 = parts["RightLowerLeg"]
		m.Part1 = parts["RightFoot"]
		m.C0 = CFrame.new(0, -0.5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.C1 = CFrame.new(0, 0.175, 0.08, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		m.Parent = parts["RightLowerLeg"]
	end

	local accFolder = Instance.new("Folder")
	accFolder.Name = "Accessories"
	accFolder.Parent = model
	do
		local aPart = Instance.new("Part")
		aPart.Name = "CyberVisorFrame"
		aPart.Size = Vector3.new(1.34, 0.36, 0.24)
		aPart.CFrame = CFrame.new(0, 5.24, -0.58, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(188, 204, 228)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_CyberVisorFrame"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "CyberVisorGlass"
		aPart.Size = Vector3.new(1.22, 0.24, 0.14)
		aPart.CFrame = CFrame.new(0, 5.24, -0.66, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Glass
		aPart.Color = Color3.fromRGB(0, 198, 255)
		aPart.Transparency = 0.3
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_CyberVisorGlass"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "EyeLeft"
		aPart.Shape = Enum.PartType.Ball
		aPart.Size = Vector3.new(0.16, 0.16, 0.12)
		aPart.CFrame = CFrame.new(-0.26, 5.24, -0.62, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_EyeLeft"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "EyeRight"
		aPart.Shape = Enum.PartType.Ball
		aPart.Size = Vector3.new(0.16, 0.16, 0.12)
		aPart.CFrame = CFrame.new(0.26, 5.24, -0.62, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_EyeRight"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SmileAccent"
		aPart.Size = Vector3.new(0.34, 0.07, 0.08)
		aPart.CFrame = CFrame.new(0, 4.9, -0.61, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0.1
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SmileAccent"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "HairBaseCap"
		aPart.Size = Vector3.new(1.38, 0.44, 1.38)
		aPart.CFrame = CFrame.new(0, 5.72, 0.04, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.SmoothPlastic
		aPart.Color = Color3.fromRGB(34, 48, 86)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_HairBaseCap"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "HairCrestMain"
		aPart.Size = Vector3.new(0.56, 0.34, 1.24)
		aPart.CFrame = CFrame.new(0, 6, 0.06, 1, 0, 0, 0, 0.983843692788, 0.179029573426, 0, -0.179029573426, 0.983843692788)
		aPart.Material = Enum.Material.SmoothPlastic
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_HairCrestMain"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "HairCrestLeft"
		aPart.Size = Vector3.new(0.34, 0.58, 0.48)
		aPart.CFrame = CFrame.new(-0.56, 5.6, -0.18, 0.975897449331, -0.218229623081, 0, 0.215442237946, 0.963432587756, -0.159318206614, 0.034767952179, 0.155478231467, 0.987227283376)
		aPart.Material = Enum.Material.SmoothPlastic
		aPart.Color = Color3.fromRGB(34, 48, 86)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_HairCrestLeft"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "HairCrestRight"
		aPart.Size = Vector3.new(0.34, 0.58, 0.48)
		aPart.CFrame = CFrame.new(0.56, 5.6, -0.18, 0.975897449331, 0.218229623081, 0, -0.215442237946, 0.963432587756, -0.159318206614, -0.034767952179, 0.155478231467, 0.987227283376)
		aPart.Material = Enum.Material.SmoothPlastic
		aPart.Color = Color3.fromRGB(34, 48, 86)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_HairCrestRight"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "HeadphoneArch"
		aPart.Size = Vector3.new(1.56, 0.18, 0.28)
		aPart.CFrame = CFrame.new(0, 5.88, 0.02, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(188, 204, 228)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_HeadphoneArch"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "EarCupLeft"
		aPart.Shape = Enum.PartType.Cylinder
		aPart.Size = Vector3.new(0.22, 0.54, 0.54)
		aPart.CFrame = CFrame.new(-0.72, 5.22, 0.02, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(168, 85, 247)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_EarCupLeft"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "EarCupRight"
		aPart.Shape = Enum.PartType.Cylinder
		aPart.Size = Vector3.new(0.22, 0.54, 0.54)
		aPart.CFrame = CFrame.new(0.72, 5.22, 0.02, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(168, 85, 247)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_EarCupRight"
		wc.Part0 = parts["Head"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "CollarTrim"
		aPart.Size = Vector3.new(1.66, 0.24, 1.18)
		aPart.CFrame = CFrame.new(0, 4.505, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(255, 208, 64)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_CollarTrim"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "JacketLapelLeft"
		aPart.Size = Vector3.new(0.58, 1.44, 0.2)
		aPart.CFrame = CFrame.new(-0.66, 3.725, -0.48, 0.998200539935, -0.059964006479, 0, 0.059964006479, 0.998200539935, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Fabric
		aPart.Color = Color3.fromRGB(26, 32, 54)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_JacketLapelLeft"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "JacketLapelRight"
		aPart.Size = Vector3.new(0.58, 1.44, 0.2)
		aPart.CFrame = CFrame.new(0.66, 3.725, -0.48, 0.998200539935, 0.059964006479, 0, -0.059964006479, 0.998200539935, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Fabric
		aPart.Color = Color3.fromRGB(26, 32, 54)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_JacketLapelRight"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "ChestCoreFrame"
		aPart.Size = Vector3.new(0.62, 0.62, 0.16)
		aPart.CFrame = CFrame.new(0, 3.905, -0.54, 0.707106781187, -0.707106781187, 0, 0.707106781187, 0.707106781187, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(255, 208, 64)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_ChestCoreFrame"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "ChestCoreGem"
		aPart.Shape = Enum.PartType.Ball
		aPart.Size = Vector3.new(0.42, 0.42, 0.28)
		aPart.CFrame = CFrame.new(0, 3.905, -0.58, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_ChestCoreGem"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
		local lt = Instance.new("PointLight")
		lt.Name = "ChestGlow"
		lt.Color = Color3.fromRGB(0, 229, 255)
		lt.Brightness = 1.6
		lt.Range = 7
		lt.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "CapeClasp"
		aPart.Size = Vector3.new(1.36, 0.2, 0.26)
		aPart.CFrame = CFrame.new(0, 4.445, 0.54, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(255, 208, 64)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_CapeClasp"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "CapeMantleUpper"
		aPart.Size = Vector3.new(1.68, 1.35, 0.14)
		aPart.CFrame = CFrame.new(0, 3.705, 0.72, 1, 0, 0, 0, 0.975897449331, -0.218229623081, 0, 0.218229623081, 0.975897449331)
		aPart.Material = Enum.Material.Fabric
		aPart.Color = Color3.fromRGB(26, 32, 54)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_CapeMantleUpper"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "CapeMantleLower"
		aPart.Size = Vector3.new(1.92, 1.25, 0.12)
		aPart.CFrame = CFrame.new(0, 2.565, 1.06, 1, 0, 0, 0, 0.942754665528, -0.333487092141, 0, 0.333487092141, 0.942754665528)
		aPart.Material = Enum.Material.Fabric
		aPart.Color = Color3.fromRGB(46, 56, 88)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_CapeMantleLower"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "BackpackShell"
		aPart.Size = Vector3.new(1.06, 0.88, 0.34)
		aPart.CFrame = CFrame.new(0, 3.945, 0.82, 1, 0, 0, 0, 0.987227283376, -0.159318206614, 0, 0.159318206614, 0.987227283376)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(26, 32, 54)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_BackpackShell"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "BackpackThrusterGlow"
		aPart.Size = Vector3.new(0.78, 0.2, 0.16)
		aPart.CFrame = CFrame.new(0, 3.545, 0.96, 1, 0, 0, 0, 0.987227283376, -0.159318206614, 0, 0.159318206614, 0.987227283376)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(168, 85, 247)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_BackpackThrusterGlow"
		wc.Part0 = parts["UpperTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "TechBelt"
		aPart.Size = Vector3.new(1.96, 0.2, 1.06)
		aPart.CFrame = CFrame.new(0, 2.805, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(28, 34, 52)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_TechBelt"
		wc.Part0 = parts["LowerTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "BeltBuckle"
		aPart.Size = Vector3.new(0.48, 0.26, 0.16)
		aPart.CFrame = CFrame.new(0, 2.805, -0.55, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(255, 208, 64)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_BeltBuckle"
		wc.Part0 = parts["LowerTorso"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "ShoulderPauldronLeft"
		aPart.Size = Vector3.new(1.06, 0.46, 1.06)
		aPart.CFrame = CFrame.new(-1.52, 4.35, 0, 0.987227283376, -0.159318206614, 0, 0.159318206614, 0.987227283376, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(188, 204, 228)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_ShoulderPauldronLeft"
		wc.Part0 = parts["LeftUpperArm"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "ShoulderPauldronRight"
		aPart.Size = Vector3.new(1.06, 0.46, 1.06)
		aPart.CFrame = CFrame.new(1.52, 4.35, 0, 0.987227283376, 0.159318206614, 0, -0.159318206614, 0.987227283376, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(188, 204, 228)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_ShoulderPauldronRight"
		wc.Part0 = parts["RightUpperArm"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "WristCuffLeft"
		aPart.Size = Vector3.new(0.88, 0.22, 0.88)
		aPart.CFrame = CFrame.new(-1.44, 2.59, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_WristCuffLeft"
		wc.Part0 = parts["LeftLowerArm"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "WristCuffRight"
		aPart.Size = Vector3.new(0.88, 0.22, 0.88)
		aPart.CFrame = CFrame.new(1.44, 2.59, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_WristCuffRight"
		wc.Part0 = parts["RightLowerArm"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "KneeGuardLeft"
		aPart.Size = Vector3.new(0.92, 0.34, 0.3)
		aPart.CFrame = CFrame.new(-0.49, 1.17, -0.42, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(255, 208, 64)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_KneeGuardLeft"
		wc.Part0 = parts["LeftLowerLeg"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "KneeGuardRight"
		aPart.Size = Vector3.new(0.92, 0.34, 0.3)
		aPart.CFrame = CFrame.new(0.49, 1.17, -0.42, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(255, 208, 64)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_KneeGuardRight"
		wc.Part0 = parts["RightLowerLeg"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "BootSoleLeft"
		aPart.Size = Vector3.new(0.94, 0.16, 1.14)
		aPart.CFrame = CFrame.new(-0.49, 0.08, -0.1, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.SmoothPlastic
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_BootSoleLeft"
		wc.Part0 = parts["LeftFoot"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "BootSoleRight"
		aPart.Size = Vector3.new(0.94, 0.16, 1.14)
		aPart.CFrame = CFrame.new(0.49, 0.08, -0.1, 1, 0, 0, 0, 1, 0, 0, 0, 1)
		aPart.Material = Enum.Material.SmoothPlastic
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_BootSoleRight"
		wc.Part0 = parts["RightFoot"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordPommel"
		aPart.Shape = Enum.PartType.Ball
		aPart.Size = Vector3.new(0.28, 0.28, 0.28)
		aPart.CFrame = CFrame.new(1.329001664476, 1.855183151962, 0.296169702682, 0.983843692788, 0.179029573426, 0, -0.104138475376, 0.572285238771, 0.813415504789, 0.14562543084, -0.800273714003, 0.581683089464)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(255, 208, 64)
		aPart.Transparency = 0
		aPart.Reflectance = 0.25
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordPommel"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordGripWrap"
		aPart.Shape = Enum.PartType.Cylinder
		aPart.Size = Vector3.new(0.96, 0.17, 0.17)
		aPart.CFrame = CFrame.new(1.425677634126, 2.164217180898, -0.13597810288, 0.179029573426, -0.983843692788, 0, 0.572285238771, 0.104138475376, 0.813415504789, -0.800273714003, -0.14562543084, 0.581683089464)
		aPart.Material = Enum.Material.Fabric
		aPart.Color = Color3.fromRGB(26, 32, 54)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordGripWrap"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordGuardCenter"
		aPart.Size = Vector3.new(0.28, 0.2, 0.92)
		aPart.CFrame = CFrame.new(1.518773012307, 2.461805505059, -0.552120434161, 0.983843692788, 0.179029573426, 0, -0.104138475376, 0.572285238771, 0.813415504789, 0.14562543084, -0.800273714003, 0.581683089464)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(255, 208, 64)
		aPart.Transparency = 0
		aPart.Reflectance = 0.28
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordGuardCenter"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordGuardWingTop"
		aPart.Size = Vector3.new(0.2, 0.14, 0.56)
		aPart.CFrame = CFrame.new(1.540256561118, 2.253918462083, -0.845925530259, 0.983843692788, 0.168175496069, -0.061388848197, -0.104138475376, 0.816507530409, 0.567864975793, 0.14562543084, -0.552297433732, 0.820829323663)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordGuardWingTop"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordGuardWingBot"
		aPart.Size = Vector3.new(0.2, 0.14, 0.56)
		aPart.CFrame = CFrame.new(1.540256561118, 2.80704100534, -0.450381029424, 0.983843692788, 0.168175496069, 0.061388848197, -0.104138475376, 0.258670744124, 0.96033568302, 0.14562543084, -0.951213145755, 0.272005119871)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(168, 85, 247)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordGuardWingBot"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordBladeCore"
		aPart.Size = Vector3.new(0.14, 3.3, 0.42)
		aPart.CFrame = CFrame.new(1.832074765803, 3.463304672908, -1.952599433667, 0.983843692788, 0.179029573426, 0, -0.104138475376, 0.572285238771, 0.813415504789, 0.14562543084, -0.800273714003, 0.581683089464)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(188, 204, 228)
		aPart.Transparency = 0
		aPart.Reflectance = 0.28
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordBladeCore"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
		local localAtts: { [string]: Attachment } = {}
		local lAtt = Instance.new("Attachment")
		lAtt.Name = "SwordTrailBase"
		lAtt.Position = Vector3.new(0, -1.55, -0.18)
		lAtt.Parent = aPart
		localAtts["SwordTrailBase"] = lAtt
		local lAtt = Instance.new("Attachment")
		lAtt.Name = "SwordTrailTip"
		lAtt.Position = Vector3.new(0, 1.65, -0.18)
		lAtt.Parent = aPart
		localAtts["SwordTrailTip"] = lAtt
		local tr = Instance.new("Trail")
		tr.Name = "BladeSlashTrail"
		tr.Attachment0 = localAtts["SwordTrailBase"]
		tr.Attachment1 = localAtts["SwordTrailTip"]
		tr.Color = ColorSequence.new(Color3.fromRGB(0, 229, 255), Color3.fromRGB(168, 85, 247))
		tr.Lifetime = 0.28
		tr.LightEmission = 1
		tr.Enabled = false
		tr.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordBladeFuller"
		aPart.Size = Vector3.new(0.17, 2.95, 0.1)
		aPart.CFrame = CFrame.new(1.819542695663, 3.455781326385, -1.873312950108, 0.983843692788, 0.179029573426, 0, -0.104138475376, 0.572285238771, 0.813415504789, 0.14562543084, -0.800273714003, 0.581683089464)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(0, 229, 255)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordBladeFuller"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
		local lt = Instance.new("PointLight")
		lt.Name = "SwordGlow"
		lt.Color = Color3.fromRGB(0, 229, 255)
		lt.Brightness = 2.2
		lt.Range = 11
		lt.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordBladeEdgeNeon"
		aPart.Size = Vector3.new(0.16, 3.28, 0.09)
		aPart.CFrame = CFrame.new(1.830284470068, 3.294898719562, -2.06093331442, 0.983843692788, 0.179029573426, 0, -0.104138475376, 0.572285238771, 0.813415504789, 0.14562543084, -0.800273714003, 0.581683089464)
		aPart.Material = Enum.Material.Neon
		aPart.Color = Color3.fromRGB(168, 85, 247)
		aPart.Transparency = 0
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordBladeEdgeNeon"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("Part")
		aPart.Name = "SwordBladeSpine"
		aPart.Size = Vector3.new(0.16, 3.25, 0.09)
		aPart.CFrame = CFrame.new(1.830284470068, 3.620264921478, -1.828260078634, 0.983843692788, 0.179029573426, 0, -0.104138475376, 0.572285238771, 0.813415504789, 0.14562543084, -0.800273714003, 0.581683089464)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(26, 32, 54)
		aPart.Transparency = 0
		aPart.Reflectance = 0.18
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordBladeSpine"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
	end
	do
		local aPart = Instance.new("WedgePart")
		aPart.Name = "SwordBladeTip"
		aPart.Size = Vector3.new(0.14, 0.96, 0.42)
		aPart.CFrame = CFrame.new(2.2134077572, 4.682272231489, -3.657182444493, 0.983843692788, 0.179029573426, 0, -0.104138475376, 0.572285238771, 0.813415504789, 0.14562543084, -0.800273714003, 0.581683089464)
		aPart.Material = Enum.Material.Metal
		aPart.Color = Color3.fromRGB(188, 204, 228)
		aPart.Transparency = 0
		aPart.Reflectance = 0.28
		aPart.Massless = true
		aPart.CanCollide = false
		aPart.Anchored = false
		aPart.TopSurface = Enum.SurfaceType.Smooth
		aPart.BottomSurface = Enum.SurfaceType.Smooth
		aPart.Parent = accFolder
		local wc = Instance.new("WeldConstraint")
		wc.Name = "Weld_SwordBladeTip"
		wc.Part0 = parts["RightHand"]
		wc.Part1 = aPart
		wc.Parent = aPart
		local em = Instance.new("ParticleEmitter")
		em.Name = "SwordSparks"
		em.Color = ColorSequence.new(Color3.fromRGB(0, 229, 255))
		em.Rate = 12
		em.Lifetime = NumberRange.new(0.35, 0.7)
		em.Speed = NumberRange.new(0.9, 2.6)
		em.LightEmission = 1
		em.Parent = aPart
	end

	local hl = Instance.new("Highlight")
	hl.Name = "SilhouetteHighlight"
	hl.DepthMode = Enum.HighlightDepthMode.Occluded
	hl.FillColor = Color3.fromRGB(0, 229, 255)
	hl.FillTransparency = 0.9
	hl.OutlineColor = Color3.fromRGB(168, 85, 247)
	hl.OutlineTransparency = 0.35
	hl.Adornee = model
	hl.Parent = model

	local bb = Instance.new("BillboardGui")
	bb.Name = "NameplateGui"
	bb.Size = UDim2.new(0, 260, 0, 88)
	bb.StudsOffset = Vector3.new(0, 2.35, 0)
	bb.AlwaysOnTop = false
	bb.MaxDistance = 64
	bb.Parent = parts["Head"]
	local card = Instance.new("Frame")
	card.Name = "Card"
	card.Size = UDim2.new(1, 0, 1, 0)
	card.BackgroundColor3 = Color3.fromRGB(16, 20, 36)
	card.BackgroundTransparency = 0.16
	card.BorderSizePixel = 0
	card.Parent = bb
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 12)
	corner.Parent = card
	local stroke = Instance.new("UIStroke")
	stroke.Color = Color3.fromRGB(0, 229, 255)
	stroke.Thickness = 2
	stroke.Parent = card
	local nameLbl = Instance.new("TextLabel")
	nameLbl.Name = "NameLabel"
	nameLbl.Size = UDim2.new(1, -16, 0, 24)
	nameLbl.Position = UDim2.new(0, 8, 0, 6)
	nameLbl.BackgroundTransparency = 1
	nameLbl.Font = Enum.Font.GothamBold
	nameLbl.TextSize = 16
	nameLbl.TextColor3 = Color3.fromRGB(0, 229, 255)
	nameLbl.Text = "NOVA // 아레나 가이드"
	nameLbl.Parent = card
	local roleLbl = Instance.new("TextLabel")
	roleLbl.Name = "RoleLabel"
	roleLbl.Size = UDim2.new(1, -16, 0, 18)
	roleLbl.Position = UDim2.new(0, 8, 0, 30)
	roleLbl.BackgroundTransparency = 1
	roleLbl.Font = Enum.Font.GothamMedium
	roleLbl.TextSize = 12
	roleLbl.TextColor3 = Color3.fromRGB(220, 228, 248)
	roleLbl.Text = "도파민 서지 NPC"
	roleLbl.Parent = card
	local speechLbl = Instance.new("TextLabel")
	speechLbl.Name = "SpeechLabel"
	speechLbl.Size = UDim2.new(1, -16, 0, 28)
	speechLbl.Position = UDim2.new(0, 8, 0, 52)
	speechLbl.BackgroundTransparency = 1
	speechLbl.Font = Enum.Font.Gotham
	speechLbl.TextSize = 12
	speechLbl.TextWrapped = true
	speechLbl.TextColor3 = Color3.fromRGB(255, 224, 128)
	speechLbl.Text = "오브를 연속 수집해 피버를 열어봐!"
	speechLbl.Parent = card

	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "InteractPrompt"
	prompt.ActionText = "대화 및 가속 버프"
	prompt.ObjectText = "NOVA // 아레나 가이드"
	prompt.KeyboardKeyCode = Enum.KeyCode.E
	prompt.HoldDuration = 0
	prompt.MaxActivationDistance = 12
	prompt.RequiresLineOfSight = false
	prompt.Parent = parts["UpperTorso"]

	local hum = Instance.new("Humanoid")
	hum.RigType = Enum.HumanoidRigType.R15
	hum.HipHeight = 2.5
	hum.WalkSpeed = 8
	hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None
	local animator = Instance.new("Animator")
	animator.Parent = hum
	hum.Parent = model
	do
		local ikc = Instance.new("IKControl")
		ikc.Name = "HeadLookIK"
		ikc.Type = Enum.IKControlType.LookAt
		ikc.ChainRoot = parts["UpperTorso"]
		ikc.EndEffector = parts["Head"]
		ikc.SmoothTime = 0.08
		ikc.Weight = 1
		ikc.Enabled = false
		ikc.Parent = hum
	end
	do
		local ikc = Instance.new("IKControl")
		ikc.Name = "LeftArmIK"
		ikc.Type = Enum.IKControlType.Transform
		ikc.ChainRoot = parts["LeftUpperArm"]
		ikc.EndEffector = parts["LeftHand"]
		ikc.SmoothTime = 0.05
		ikc.Weight = 1
		ikc.Enabled = false
		ikc.Parent = hum
	end
	do
		local ikc = Instance.new("IKControl")
		ikc.Name = "RightArmIK"
		ikc.Type = Enum.IKControlType.Transform
		ikc.ChainRoot = parts["RightUpperArm"]
		ikc.EndEffector = parts["RightHand"]
		ikc.SmoothTime = 0.05
		ikc.Weight = 1
		ikc.Enabled = false
		ikc.Parent = hum
	end
	do
		local ikc = Instance.new("IKControl")
		ikc.Name = "LeftFootIK"
		ikc.Type = Enum.IKControlType.Position
		ikc.ChainRoot = parts["LeftUpperLeg"]
		ikc.EndEffector = parts["LeftFoot"]
		ikc.SmoothTime = 0.05
		ikc.Weight = 1
		ikc.Enabled = false
		ikc.Parent = hum
	end
	do
		local ikc = Instance.new("IKControl")
		ikc.Name = "RightFootIK"
		ikc.Type = Enum.IKControlType.Position
		ikc.ChainRoot = parts["RightUpperLeg"]
		ikc.EndEffector = parts["RightFoot"]
		ikc.SmoothTime = 0.05
		ikc.Weight = 1
		ikc.Enabled = false
		ikc.Parent = hum
	end

	local brain = Instance.new("Script")
	brain.Name = "NPCBrain"
	brain.Source = [[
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
]]
	brain.Parent = model

	if spawnCFrame then
		model:PivotTo(spawnCFrame)
	end
	model.Parent = if parent then parent else workspace
	return model
end

return buildNpc
