minimal html js

click to draw random points with mass from -1 (negative mass cause negative gravity) to 4

view mode draw gravity : potential | magnitude

in each point calculate and visualize gravity as color to form gradient
-1 B
0 transparent
1 green
2 Y
3 R
on the distance of L px (slider). default is 50px.

so single body with mass 2 create Y color on the default distance from this mass, (at closer distance -> red, ta more distance ...-> green, then transparent)

maybe need some correction to full transparent -0.1...0.5 and gradient outside this range.

notes:
- negative magnitude ..blue to better visual. so negative gradient is not module but stay negative from transparent to blue
- magnitude should be zero between 2 same mass


add selector
- default gradient (current implementation)
- escape distance: farthest distance the rocket reaches using available Δv from point x,y
escape distance (ed) colors mean fly out Red<2*ed, Y<3*ed,  G <4*ed from planet, transparent >4*ed. it is ok to use for test few (8) directions without whole brute force trajectory search if there is no faster approach.
upd:
to simplify task better use/understand escape distance (ed) as max distance from nearest planet that we can get using available Δv

slider for ed , default 50px.

So in this modes colors show what rocket is sufficient for what situation and avoid heavy planets or black holes

optimize, use pre-calculated gravity field, as we already calculated them

upd2:
new mode: 
- start calculation with finding points of interest: where it become Red<2*ed, where it become Y, G. this is like find equipotential figures.
- you can start with just 1 trajectory per point, cache points and gradually calculate more (without freezing page js), make image more precise and then filing other areas that has lower importance.
- if user move cursor over canvas - it is useful calculate these points with better precision (more samples)


think can GPU help in this task. at least we can interpolate result on gpu.

open questions:
i dont know do we need log scale to linearize high gravity to fit display color range. now it looks ok, but may be better.
