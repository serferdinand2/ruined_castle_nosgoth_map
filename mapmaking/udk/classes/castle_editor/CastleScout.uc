// The body sizes the editor measures the walking map with; everything else as UTScout has it.
// The editor marks every link of the walking map with the widest of these sizes that fits through it, and a bot only
// takes a link marked at least as wide as its own body. The game's fighters are 28 to 42 units wide (radius); with
// UTScout's sizes every 2.5 m staircase came out as 22, so no bot ever changed floors. Fighter fits them all.
// Only the editor uses this class: the map doesn't name it.
class CastleScout extends UTScout;

defaultproperties
{
	PathSizes.Empty
	PathSizes(0)=(Desc=Crouched,Radius=22,Height=29)
	PathSizes(1)=(Desc=Human,Radius=22,Height=44)
	PathSizes(2)=(Desc=Fighter,Radius=48,Height=44)
	PathSizes(3)=(Desc=Small,Radius=72,Height=44)
	PathSizes(4)=(Desc=Common,Radius=100,Height=44)
	PathSizes(5)=(Desc=Max,Radius=140,Height=100)
	PathSizes(6)=(Desc=Vehicle,Radius=260,Height=100)
}
