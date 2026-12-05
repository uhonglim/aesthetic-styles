[out:json][timeout:120];
(
  way["building"](24.437,118.055,24.455,118.072);
  relation["building"](24.437,118.055,24.455,118.072);
  way["highway"](24.437,118.055,24.455,118.072);
  way["natural"="coastline"](24.430,118.045,24.462,118.080);
  way["natural"~"water|beach|bare_rock|wood|scrub|cliff|peak"](24.437,118.055,24.455,118.072);
  node["natural"="peak"](24.437,118.055,24.455,118.072);
  way["landuse"](24.437,118.055,24.455,118.072);
  way["leisure"](24.437,118.055,24.455,118.072);
  way["man_made"~"pier|breakwater"](24.437,118.055,24.455,118.072);
);
out geom tags;
