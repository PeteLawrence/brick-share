import { gzipSync } from "node:zlib";
import { Readable } from "node:stream";
export function fixture(file) {
  const csv = {
    themes: "id,name\n1,Ideas",
    colors:
      "id,name,rgb,is_trans\n1,Red,FF0000,False\n2,Blue,0000FF,False\n3,Crimson,EB1010,False\n4,Clear Red,FF0000,True",
    part_relationships:
      "rel_type,child_part_num,parent_part_num\nA,3010,3001\nA,3011,3010\nM,3001b,3001\nP,3001pr,3001\nT,3001pat,3001\nR,333,3001\nA,9001,9002",
    parts: 'part_num,name\n3001,"Brick, 2 x 4"',
    sets: "set_num,name,year,theme_id,num_parts,img_url\n21338-1,Cabin,2023,1,1,\n10295-1,Car,2021,1,2,",
    inventories:
      "id,version,set_num\n1,1,21338-1\n2,2,21338-1\n3,1,10295-1\n4,1,fig-1",
    minifigs: "fig_num,name,num_parts,img_url\nfig-1,Cabin guest,4,/icon.svg",
    inventory_minifigs: "inventory_id,fig_num,quantity\n2,fig-1,2",
    inventory_sets: "inventory_id,set_num,quantity\n5,10295-1,1",
    inventory_parts:
      "inventory_id,part_num,color_id,quantity,is_spare,img_url\n1,3001,1,7,False,\n4,3001,1,1,False,/icon.svg\n3,3001,1,1,True,\n3,3001,2,3,True,\n3,3001,3,2,True,\n3,3001,4,1,True,\n3,3001b,1,1,True,\n3,3001pr,1,1,True,\n3,3001pat,1,1,True,\n3,3010,1,1,True,\n1,3010,1,1,False,/icon.svg\n3,3011,1,1,True,\n3,333,1,1,True,",
  };
  return Readable.from([gzipSync(csv[file])]);
}
