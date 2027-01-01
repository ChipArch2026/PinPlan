;; PinPlan 0.6.0 | explicit, read-only top-level snapshot. No init hook.
;; In CIW: load("/absolute/path/pinplan.il")
;; ppOAExport("library" "top" "/new/path/top.tsv")
;; ppOAWindows("library" "top" "WINDOW_LAYER" "drawing" "/new/path/windows.csv")
;; ppOAMultiWindows("library" "top" "WINDOW_LAYER" "drawing" "/new/path/openings.csv")
;; Use saved views. No layout geometry or net connectivity is inferred.

procedure(ppOAField(value)
  let((s)
    s=if(value then value else "")
    unless(stringp(s) error("PinPlan: unexpected non-text field %L.\n" s))
    when(index(s "\t") || index(s "\r") || index(s "\n")
      error("PinPlan: tabs or newlines in OA field.\n"))
    s
  )
)

procedure(ppOAReadView(lib cell view)
  let((cv)
    when(ddGetObj(lib cell view)
      cv=dbOpenCellViewByType(lib cell view "" "r")
      unless(cv error("PinPlan: existing view could not be opened read-only: %s.\n" view))
      when(cv~>modifiedButNotSaved
        dbClose(cv)
        error("PinPlan: %s has unsaved edits. Export a saved copy.\n" view))
    )
    cv
  )
)

procedure(ppOAWriteSnapshot(out lib cell sch lay)
  let((nTerms nInst nLinks cv box termNet pinName)
    nTerms=0 nInst=0 nLinks=0
    when(lay && lay~>userUnits!="micron"
      error("PinPlan: only micron layout views are supported. Got %L.\n" lay~>userUnits))
    when(lay && lay~>mosaics
      error("PinPlan: top-level mosaic instances require explicit expansion in a separate copy.\n"))
    fprintf(out "PINPLAN_OA\t1\t%s\t%s\tum\n" ppOAField(lib) ppOAField(cell))
    fprintf(out "VIEW\tschematic\t%s\n" if(sch then "present" else "missing"))
    fprintf(out "VIEW\tlayout\t%s\n" if(lay then "present" else "missing"))
    foreach(cv list(sch lay)
      when(cv
        foreach(term cv~>terminals
          termNet=term~>net
          fprintf(out "TERM\t%s\t%s\t%s\t%s\n" ppOAField(cv~>viewName)
            ppOAField(term~>name) ppOAField(term~>direction)
            ppOAField(when(termNet termNet~>name)))
          nTerms=nTerms+1
        )
      )
    )
    when(lay
      foreach(inst lay~>instances
        box=inst~>bBox
        unless(box && inst~>name && inst~>libName && inst~>cellName && inst~>orient
          error("PinPlan: incomplete instance data. No snapshot produced.\n"))
        fprintf(out "INST\t%s\t%s\t%s\t%s\t%.12g\t%.12g\t%.12g\t%.12g\n"
          ppOAField(inst~>name) ppOAField(inst~>libName) ppOAField(inst~>cellName)
          ppOAField(inst~>orient) xCoord(lowerLeft(box)) yCoord(lowerLeft(box))
          xCoord(upperRight(box)) yCoord(upperRight(box)))
        nInst=nInst+1
        foreach(it inst~>instTerms
          when(it~>net
            pinName=when(it~>term it~>term~>name)
            unless(pinName && it~>net~>name error("PinPlan: unresolved instance terminal.\n"))
            fprintf(out "LINK\t%s\t%s\t%s\n" ppOAField(inst~>name)
              ppOAField(pinName) ppOAField(it~>net~>name))
            nLinks=nLinks+1
          )
        )
      )
    )
    when(nTerms>16384 || nInst>16384 || nLinks>65536
      error("PinPlan: snapshot exceeds the single-project record limit.\n"))
    fprintf(out "END\t%d\t%d\t%d\n" nTerms nInst nLinks)
    list(nTerms nInst nLinks)
  )
)

procedure(ppOAExport(lib cell path)
  let((out sch lay result)
    unless(stringp(lib) && stringp(cell) && stringp(path) && strlen(path)>1 && substring(path 1 1)=="/"
      error("PinPlan: specify a library, cell and an absolute new TSV path.\n"))
    when(isFile(path) || isDir(path) || isLink(path)
      error("PinPlan: output already exists or is a link. Choose a new path.\n"))
    unless(ddGetObj(lib cell) error("PinPlan: cell not found in current library map.\n"))
    unwindProtect(
      progn(
        sch=ppOAReadView(lib cell "schematic")
        lay=ppOAReadView(lib cell "layout")
        unless(sch || lay error("PinPlan: neither saved view is available.\n"))
        out=outfile(path "w")
        unless(out error("PinPlan: cannot open output file.\n"))
        result=ppOAWriteSnapshot(out lib cell sch lay)
      )
      progn(
        when(out close(out))
        when(lay dbClose(lay))
        when(sch dbClose(sch))
      )
    )
    printf("PINPLAN_OA_OK %s/%s %L\n" lib cell result)
    result
  )
)

;; Only direct shapes on the specified LPP are considered. No layers are guessed.
procedure(ppOACsvName(value)
  let((s)
    s=ppOAField(value)
    when(strlen(s)==0 || index(s ",") || index(s "\"") ||
         member(substring(s 1 1) list("=" "+" "-" "@" " ")) ||
         substring(s strlen(s) 1)==" "
      error("PinPlan: unsupported or empty CSV name.\n"))
    s
  )
)

procedure(ppOAWindowRow(master layer purpose)
  let((found shape bb win x0 y0 x1 y1 dx dy)
    bb=master~>bBox
    when(bb && master~>userUnits=="micron" && !master~>modifiedButNotSaved
      found=setof(s master~>shapes s~>layerName==layer && s~>purpose==purpose)
      when(length(found)==1 && car(found)~>objType=="rect"
        shape=car(found)
        win=shape~>bBox
        x0=xCoord(lowerLeft(win)) y0=yCoord(lowerLeft(win))
        x1=xCoord(upperRight(win)) y1=yCoord(upperRight(win))
        when(x1>x0 && y1>y0
          dx=(x0+x1-xCoord(lowerLeft(bb))-xCoord(upperRight(bb)))/2.0
          dy=(y0+y1-yCoord(lowerLeft(bb))-yCoord(upperRight(bb)))/2.0
          sprintf(nil "%s,%s,%.12g,%.12g,%.12g,%.12g,%s,%s\n"
            ppOACsvName(master~>libName) ppOACsvName(master~>cellName)
            dx dy x1-x0 y1-y0 layer purpose)
        )
      )
    )
  )
)

;; Sort in R0 coordinates, never in the placed instance's coordinate system.
;; Each item holds the local centre offset and the two half-extents.
procedure(ppOABeforeOpen(a b)
  car(a)<car(b) || (car(a)==car(b) && cadr(a)<cadr(b))
)

procedure(ppOAMasterOpenings(master layer purpose)
  let((bb found ok items x0 x1 y0 y1 box cx cy entry seq rows)
    bb=master~>bBox
    when(bb && master~>userUnits=="micron" && !master~>modifiedButNotSaved
      found=setof(s master~>shapes s~>layerName==layer && s~>purpose==purpose)
      when(length(found)>4096 error("PinPlan: more than 4096 shapes on selected LPP.\n"))
      cx=(xCoord(lowerLeft(bb))+xCoord(upperRight(bb)))/2.0
      cy=(yCoord(lowerLeft(bb))+yCoord(upperRight(bb)))/2.0
      ok=t
      foreach(s found
        if(s~>objType!="rect" || !s~>bBox then
          ok=nil
        else
          box=s~>bBox
          x0=xCoord(lowerLeft(box)) y0=yCoord(lowerLeft(box))
          x1=xCoord(upperRight(box)) y1=yCoord(upperRight(box))
          entry=list((x0+x1)/2.0-cx (y0+y1)/2.0-cy (x1-x0)/2.0 (y1-y0)/2.0)
          ;; Touching rectangles cannot be treated as independent openings.
          when(x1<=x0 || y1<=y0 || exists(p items
            abs(car(p)-car(entry))<=caddr(p)+caddr(entry)+1e-9 &&
            abs(cadr(p)-cadr(entry))<=cadddr(p)+cadddr(entry)+1e-9)
            ok=nil)
          items=cons(entry items)
        )
      )
      when(ok
        seq=0
        foreach(e sort(items 'ppOABeforeOpen)
          seq=seq+1
          rows=cons(sprintf(nil "%s,%s,W%d,%.12g,%.12g,%.12g,%.12g,%s,%s\n"
            ppOACsvName(master~>libName) ppOACsvName(master~>cellName)
            seq car(e) cadr(e) 2*caddr(e) 2*cadddr(e) layer purpose) rows)
        )
        reverse(rows)
      )
    )
  )
)

procedure(ppOAWindowRows(lay layer purpose @optional multi)
  let((masters keys key master scale rows batch single skipped count)
    masters=makeTable('ppOAMasterTable nil)
    skipped=0 count=0
    when(lay~>userUnits!="micron" || lay~>mosaics || length(lay~>instances)>16384
      error("PinPlan: expected a micron layout with <=16384 direct instances and no mosaic.\n"))
    foreach(inst lay~>instances
      unless(inst~>libName && inst~>cellName
        error("PinPlan: unresolved master identity.\n"))
      key=strcat(ppOAField(inst~>libName) "\t" ppOAField(inst~>cellName))
      master=inst~>master
      scale=caddr(inst~>transform)
      unless(masters[key] keys=cons(key keys))
      ;; A CSV key is lib + cell only. Never collapse multiple views,
      ;; evaluated PCell variants or scaled placements into a single row.
      if(!master || (scale && scale!=1.0) ||
         (masters[key] && masters[key]!=master)
        then masters[key]='ambiguous
        else masters[key]=master)
    )
    foreach(k sort(keys 'alphalessp)
      master=masters[k]
      batch=when(master!='ambiguous
        if(multi then ppOAMasterOpenings(master layer purpose)
          else
            single=ppOAWindowRow(master layer purpose)
            when(single list(single))))
      if(batch then
        count=count+length(batch)
        when(count>4096 error("PinPlan: more than 4096 window records.\n"))
        foreach(row batch rows=cons(row rows))
        else
          skipped=skipped+1
          when(skipped<=20
            printf("PINPLAN_WINDOW_SKIPPED %s %s\n" k
              cond(
                (master=='ambiguous "ambiguous or scaled master")
                (multi "missing, invalid or touching direct rectangles on selected LPP")
                (t "no unique saved direct rectangle on selected LPP"))))
      )
    )
    list(reverse(rows) skipped)
  )
)

procedure(ppOAWriteWindows(lib cell layer purpose path multi)
  let((lay out result)
    unless(stringp(lib) && stringp(cell) && stringp(path) && strlen(path)>1 && substring(path 1 1)=="/"
      error("PinPlan: specify a library, cell, layer, purpose and an absolute new CSV path.\n"))
    ppOACsvName(layer)
    ppOACsvName(purpose)
    when(isFile(path) || isDir(path) || isLink(path)
      error("PinPlan: output already exists or is a link. Choose a new path.\n"))
    unwindProtect(
      progn(
        lay=ppOAReadView(lib cell "layout")
        unless(lay error("PinPlan: no saved layout view.\n"))
        result=ppOAWindowRows(lay layer purpose multi)
        when(isFile(path) || isDir(path) || isLink(path)
          error("PinPlan: output already exists. Choose a new path.\n"))
        out=outfile(path "w")
        unless(out error("PinPlan: cannot open output file.\n"))
        fprintf(out "%s\n" if(multi then "lib,cell,window,dx,dy,width,height,layer,purpose"
                             else "lib,cell,dx,dy,width,height,layer,purpose"))
        foreach(row car(result) fprintf(out "%s" row))
      )
      progn(
        when(out close(out))
        when(lay dbClose(lay))
      )
    )
    printf("%s %s/%s %d exported, %d skipped\n"
      if(multi then "PINPLAN_MULTI_OK" else "PINPLAN_WINDOWS_OK")
      lib cell length(car(result)) cadr(result))
    list(length(car(result)) cadr(result))
  )
)

procedure(ppOAWindows(lib cell layer purpose path)
  ppOAWriteWindows(lib cell layer purpose path nil)
)

procedure(ppOAMultiWindows(lib cell layer purpose path)
  ppOAWriteWindows(lib cell layer purpose path t)
)
