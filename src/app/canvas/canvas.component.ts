import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { Subject } from 'rxjs';
import { buffer, map, throttleTime } from 'rxjs/operators';
import { Image } from '../image';
import { Point, SvgPath, SvgControlPoint, SvgItem, SvgPoint } from '../../lib/svg';

/* eslint-disable @angular-eslint/component-selector */
@Component({
  selector: '[app-canvas]',
  templateUrl: './canvas.component.html',
  styleUrls: ['./canvas.component.css']
})
export class CanvasComponent implements OnInit, OnChanges, AfterViewInit {
  get canvasWidth(): number { return this._canvasWidth; }
  set canvasWidth(canvasWidth: number) { this._canvasWidth = canvasWidth; this.canvasWidthChange.emit(this._canvasWidth); }
  get canvasHeight(): number { return this._canvasHeight; }
  set canvasHeight(canvasHeight: number) { this._canvasHeight = canvasHeight; this.canvasHeightChange.emit(this._canvasHeight); }
  get draggedPoint(): SvgPoint | null { return this._draggedPoint; }
  @Input() set draggedPoint(draggedPoint: SvgPoint| null ) { this._draggedPoint = draggedPoint; this.draggedPointChange.emit(this.draggedPoint); }
  get focusedItem(): SvgItem | null { return this._focusedItem; }
  @Input() set focusedItem(focusedItem: SvgItem | null) { this._focusedItem = focusedItem; this.focusedItemChange.emit(this.focusedItem); }
  get hoveredItem(): SvgItem | null { return this._hoveredItem; }
  @Input() set hoveredItem(hoveredItem: SvgItem | null ) { this._hoveredItem = hoveredItem; this.hoveredItemChange.emit(this.hoveredItem); }
  get wasCanvasDragged(): boolean { return this._wasCanvasDragged; }
  @Input() set wasCanvasDragged(wasCanvasDragged: boolean) {
    this._wasCanvasDragged = wasCanvasDragged;
    this.wasCanvasDraggedChange.emit(this._wasCanvasDragged);
  }
  get focusedImage(): Image | null { return this._focusedImage; }
  @Input() set focusedImage(focusedImage: Image | null) { this._focusedImage = focusedImage; this.focusedImageChange.emit(this.focusedImage); }

  constructor(public canvas: ElementRef) { }
  @Input() parsedPath?: SvgPath;
  @Input() targetPoints: SvgPoint[] = [];
  @Input() controlPoints: SvgControlPoint[] = [];

  @Input() decimals?: number;
  @Input() viewPortX = 0;
  @Input() viewPortY = 0;
  @Input() viewPortWidth = 0;
  @Input() viewPortHeight = 0;
  @Input() strokeWidth = 1;
  @Input() preview = false;
  @Input() filled = false;
  @Input() showTicks = false;
  @Input() draggedIsNew = false;
  @Input() images: Image[] = [];
  @Input() editImages = true;

  // Allow overriding grid step from parent
  @Input() gridStep?: number;

  // Expose selection to parent
  @Input() selectedIndices: number[] = [];
  @Output() selectedIndicesChange = new EventEmitter<number[]>();

  @Output() afterModelChange = new EventEmitter<void>();
  @Output() dragging = new EventEmitter<boolean>();
  @Output() viewPort = new EventEmitter<{x: number, y: number, w: number, h: number | null, force?: boolean}>();
  @Output() hoverPosition = new EventEmitter<{x: number, y: number} | undefined>();
  @Output() cursorPosition = new EventEmitter<Point & {decimals?: number} | undefined>();

  _canvasWidth = 0;
  @Output() canvasWidthChange = new EventEmitter<number>();

  _canvasHeight = 0;
  @Output() canvasHeightChange = new EventEmitter<number>();

  _draggedPoint: SvgPoint | null = null;
  @Output() draggedPointChange = new EventEmitter<SvgPoint | null>();

  _focusedItem: SvgItem | null = null;
  @Output() focusedItemChange = new EventEmitter<SvgItem | null>();

  _hoveredItem: SvgItem | null = null;
  @Output() hoveredItemChange = new EventEmitter<SvgItem | null>();

  _wasCanvasDragged = false;
  @Output() wasCanvasDraggedChange = new EventEmitter<boolean>();

  _focusedImage: Image | null = null;
  @Output() focusedImageChange = new EventEmitter<Image | null>();

  draggedEvt: MouseEvent | TouchEvent | null = null;
  wheel$ = new Subject<WheelEvent>();
  dragWithoutClick = true;
  draggedImage: Image | null = null;
  draggedImageType = 0;
  xGrid: number[] = [];
  yGrid: number[] = [];
  xGridSecondary: number[] = [];
  yGridSecondary: number[] = [];
  gridLabelStep = 1;

  // Selection state
  selecting = false;
  selectionStart?: MouseEvent | TouchEvent;
  selectionRect?: { x: number; y: number; w: number; h: number };

  // Dragging selected items
  draggingSelection = false;
  selectionOriginalValues: Map<number, number[]> = new Map();
  selectionDragStart?: { x: number; y: number };

  // Utility functions
  min = Math.min;
  abs = Math.abs;
  trackByIndex = (idx: number, _: unknown) => idx;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['viewPortX'] || changes['viewPortY'] || changes['viewPortWidth'] || changes['viewPortHeight'] || changes['showTicks'] || changes['gridStep']) {
      this.refreshGrid();
    }
    if (changes['draggedPoint'] && changes['draggedPoint'].currentValue) {
      this.startDrag(changes['draggedPoint'].currentValue);
    }
  }

  ngAfterViewInit() {
    setTimeout(() => {
      this.refreshCanvasSize();
    });
    window.addEventListener('resize', () => {
      this.refreshCanvasSize();
    });

    // Following line is a workaround for a bug in Safari preventing the Wheel events to be fired:
    window.addEventListener('wheel', () => { /* */ });
  }

  ngOnInit(): void {
    const cap = (val:number, max:number) => val > max ? max : val < -max ? -max : val;
    const throttler = throttleTime(20, undefined, {leading: false, trailing: true});
    this.wheel$
      .pipe( buffer(this.wheel$.pipe(throttler)) )
      .pipe( map(ev => ({
          event: ev[0],
          deltaY: ev.reduce((acc, cur) => acc + cap(cur.deltaY, 50), 0)
      })))
      .subscribe(this.mousewheel.bind(this));
  }

  @HostListener('mousedown', ['$event']) onMouseDown($event: MouseEvent) {
    this.startDragCanvas($event);
    $event.stopPropagation();
  }
  @HostListener('mousemove', ['$event']) onMouseMove($event: MouseEvent) {
    this.drag($event);
  }
  @HostListener('mouseup', ['$event'])  onMouseUp($event: MouseEvent) {
    this.stopDrag();
  }
  @HostListener('touchstart', ['$event']) onTouchStart($event: TouchEvent) {
    this.startDragCanvas($event);
    $event.preventDefault();
    $event.stopPropagation();
  }
  @HostListener('touchmove', ['$event']) onTouchMove($event: TouchEvent) {
    this.drag($event);
  }
  @HostListener('touchend', ['$event']) onTouchEnd($event: TouchEvent) {
    this.stopDrag();
  }
  @HostListener('wheel', ['$event']) onWheel($event: WheelEvent) {
    this.wheel$.next($event);
  }
  @HostListener('click', ['$event']) onClick($event: MouseEvent) {
    this.hoveredItem = null;
  }


  refreshCanvasSize() {
    const rect = this.canvas.nativeElement.parentNode.getBoundingClientRect();
    this.canvasWidth = rect.width;
    this.canvasHeight = rect.height;

    this.viewPort.emit({
      x: this.viewPortX,
      y: this.viewPortY,
      w: this.viewPortWidth,
      h: null,
      force: true
    });
  }

  round(value: number): number {
    return Math.round(value * 1e10) / 1e10;
  }

  isEvenTick(value: number): boolean {
    return Number.isInteger(this.round(value / this.gridLabelStep));
  }

  refreshGrid() {
    const minPx = 10;
    const raw = this.canvasWidth > 0 ? minPx * this.viewPortWidth / this.canvasWidth  : 1;
    const e = Math.ceil(Math.log10(Math.max(raw, 1e-10)));

    // Allow parent to override grid step
    let step: number;
    if (this.gridStep && this.gridStep > 0) {
      step = this.gridStep;
    } else {
      step = Math.pow(10, Math.max(e, -4));
      if(!this.showTicks) {
        step = Math.max(step, 1);
      }
    }
    const xStart = Math.floor(this.viewPortX / step) * step;
    const xCount = Math.ceil(this.viewPortWidth / step) + 2;
    this.xGrid = Array.from({length: xCount}, (_, i) => this.round(xStart + i * step));
    const yStart = Math.floor(this.viewPortY / step) * step;
    const yCount = Math.ceil(this.viewPortHeight / step) + 2;
    this.yGrid = Array.from({length: yCount}, (_, i) => this.round(yStart + i * step));

    if(this.showTicks) {
      const secStep = (step < 1 ? 10 : 5 )*step;
      const xSecStart = Math.floor(this.viewPortX / secStep) * secStep;
      const xSecCount = Math.ceil(this.viewPortWidth / secStep) + 2;
      this.xGridSecondary = Array.from({length: xSecCount}, (_, i) => this.round(xSecStart + i * secStep));
      const ySecStart = Math.floor(this.viewPortY / secStep) * secStep;
      const ySecCount = Math.ceil(this.viewPortHeight / secStep) + 2;
      this.yGridSecondary = Array.from({length: ySecCount}, (_, i) => this.round(ySecStart + i * secStep));
    } else {
      this.xGridSecondary = [];
      this.yGridSecondary = [];
    }
  }

  eventToLocation(event: MouseEvent | TouchEvent, idx = 0): {x: number, y: number} {
    const rect = this.canvas.nativeElement.getBoundingClientRect();
    const touch = event instanceof MouseEvent ? event : event.touches[idx];
    const x = this.viewPortX + (touch.clientX - rect.left) * this.strokeWidth;
    const y = this.viewPortY + (touch.clientY - rect.top) * this.strokeWidth;
    return {x, y};
  }

  pinchToZoom(previousEvent: MouseEvent | TouchEvent, event: MouseEvent | TouchEvent) {
    if ( window.TouchEvent
      && previousEvent instanceof TouchEvent
      && event instanceof TouchEvent
      && previousEvent.touches.length >= 2
      && event.touches.length >= 2)
    {
      const pt = this.eventToLocation(event, 0);
      const pt2 = this.eventToLocation(event, 1);
      const oriPt = this.eventToLocation(previousEvent, 0);
      const oriPt2 = this.eventToLocation(previousEvent, 1);
      const ptm = {x: 0.5 * (pt.x + pt2.x) , y: 0.5 * (pt.y + pt2.y)};
      const oriPtm = {x: 0.5 * (oriPt.x + oriPt2.x) , y: 0.5 * (oriPt.y + oriPt2.y)};
      const delta = {x: oriPtm.x - ptm.x , y: oriPtm.y - ptm.y};
      const k =
        Math.sqrt((oriPt.x - oriPt2.x) * (oriPt.x - oriPt2.x) + (oriPt.y - oriPt2.y) * (oriPt.y - oriPt2.y)) /
        Math.sqrt((pt.x - pt2.x) * (pt.x - pt2.x) + (pt.y - pt2.y) * (pt.y - pt2.y));
      return {zoom: k, delta, center: ptm};
    }
    return null;
  }

  mousewheel(event: {event: WheelEvent, deltaY: number}) {
    const scale = Math.pow(1.005, event.deltaY);
    const pt = this.eventToLocation(event.event);

    this.zoomViewPort(scale, pt);
  }

  zoomViewPort(scale: number,  pt?: {x: number, y: number}) {
    if (!pt) {
      pt = {x: this.viewPortX + 0.5 * this.viewPortWidth, y: this.viewPortY + 0.5 * this.viewPortHeight};
    }
    const w = scale * this.viewPortWidth;
    const h = scale * this.viewPortHeight;
    const x = this.viewPortX + ((pt.x - this.viewPortX) - scale * (pt.x - this.viewPortX));
    const y = this.viewPortY + ((pt.y - this.viewPortY) - scale * (pt.y - this.viewPortY));

    this.viewPort.emit({x, y, w, h});
  }

  startDrag(item: SvgPoint, evt?: MouseEvent | TouchEvent) {
    if (item !== this.draggedPoint) {
      this.dragWithoutClick = false;
    }

    this.dragging.emit(true);
    this.setCursorPosition({...item, decimals: this.decimals});

    if (item.itemReference.getType().toLowerCase() === 'z') {
      return;
    }

    const idx = this.parsedPath ? this.parsedPath.path.indexOf(item.itemReference) : -1;

    // If clicking on an item that is already in selection with left button, start moving the whole selection
    if (this.selectedIndices && idx >= 0 && this.selectedIndices.indexOf(idx) >= 0) {
      // if event indicates middle button, handled elsewhere; for left-button start group drag too
      this.draggingSelection = true;
      this.dragging.emit(true);
      this.selectionOriginalValues.clear();
      this.selectedIndices.forEach(i => {
        this.selectionOriginalValues.set(i, this.parsedPath!.path[i].values.slice());
      });
      // use event position as start if provided
      this.selectionDragStart = evt ? this.eventToLocation(evt) : undefined;
      this.draggedEvt = evt || null;
      this.focusedItem = item.itemReference;
      return;
    }

    // selecting a single item via clicking clears multi-selection
    this.selectedIndices = [];
    this.selectedIndicesChange.emit(this.selectedIndices);
    this.focusedItem = item.itemReference;
    this.draggedPoint = item;
  }

  startDragCanvas(event: MouseEvent | TouchEvent) {
    // Distinguish left-drag (selection), middle-drag (move selection or pan), otherwise pan
    if (event instanceof MouseEvent) {
      // Left button -> start selection rectangle
      if (event.button === 0) {
        this.selecting = true;
        this.selectionStart = event;
        const pt = this.eventToLocation(event);
        this.selectionRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
        this.dragWithoutClick = false;
        this.wasCanvasDragged = false;
        event.stopPropagation();
        return;
      }

      // Middle button -> if something is selected, start moving selection, otherwise start panning
      if (event.button === 1) {
        if (this.selectedIndices && this.selectedIndices.length > 0 && this.parsedPath) {
          this.draggingSelection = true;
          this.dragging.emit(true);
          this.selectionOriginalValues.clear();
          this.selectedIndices.forEach(idx => {
            // store a copy of original values
            this.selectionOriginalValues.set(idx, this.parsedPath!.path[idx].values.slice());
          });
          this.selectionDragStart = this.eventToLocation(event);
          this.draggedEvt = event;
          event.stopPropagation();
          return;
        }
        // else fallthrough to panning
      }
    }

    // Default behaviour (pan) or touch
    this.draggedEvt = event;
    this.wasCanvasDragged = false;
    this.dragWithoutClick = false;
  }

  startDragImage(event: MouseEvent | TouchEvent, im: Image, type: number): void {
    this.dragging.emit(true);
    this.draggedEvt = event;
    this.draggedImage = im;
    this.draggedImageType = type;
    this.focusedImage = im;
  }

  stopDrag() {
    // flush any pending drag
    if (this.draggedPoint && this.draggedEvt) {
      this.drag(this.draggedEvt);
    }

    // End selection drag (moving selected items)
    if (this.draggingSelection) {
      this.draggingSelection = false;
      this.selectionOriginalValues.clear();
      this.selectionDragStart = undefined;
    }

    this.dragging.emit(false);

    if (!this.draggedPoint && !this.wasCanvasDragged && !this.selecting) {
      // unselect action
      this.focusedItem = null;
      this.setCursorPosition(undefined);
    }
    if (!this.draggedImage && !this.wasCanvasDragged) {
      this.focusedImage = null;
    }

    // clear selection rectangle if any
    if (this.selecting) {
      this.selecting = false;
      this.selectionStart = undefined;
      // selectionRect already finalized in drag -> leave selectedIndices as-is
    }

    this.draggedPoint = null;
    this.draggedEvt = null;
    this.dragWithoutClick = true;

    this.draggedImage = null;
  }

  drag(event: MouseEvent | TouchEvent) {
    const pt = this.eventToLocation(event);
    this.hoverPosition.emit(pt);

    // If we are drawing a selection rectangle (left-drag)
    if (this.selecting && this.selectionStart && this.selectionRect) {
      const start = this.eventToLocation(this.selectionStart);
      const x1 = Math.min(start.x, pt.x);
      const x2 = Math.max(start.x, pt.x);
      const y1 = Math.min(start.y, pt.y);
      const y2 = Math.max(start.y, pt.y);
      this.selectionRect = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      // compute selected items: any item whose target or control point lies within box
      const selectedSet = new Set<number>();
      if (this.parsedPath) {
        this.parsedPath.path.forEach((item, idx) => {
          const t = item.targetLocation();
          if (t.x >= x1 && t.x <= x2 && t.y >= y1 && t.y <= y2) {
            selectedSet.add(idx);
          }
        });
        // control points
        this.controlPoints.forEach(cp => {
          const it = this.parsedPath!.path.indexOf(cp.itemReference);
          if (cp.x >= x1 && cp.x <= x2 && cp.y >= y1 && cp.y <= y2) {
            if (it >= 0) selectedSet.add(it);
          }
        });
      }
      this.selectedIndices = Array.from(selectedSet).sort((a,b)=>a-b);
      this.selectedIndicesChange.emit(this.selectedIndices);
      event.stopPropagation();
      return;
    }

    // If moving a selection (middle-drag)
    if (this.draggingSelection && this.selectionDragStart && this.parsedPath) {
      // if mouse button released (some browsers) stop
      if (!this.dragWithoutClick && event instanceof MouseEvent && event.buttons === 0) {
        this.stopDrag();
        return;
      }

      event.stopPropagation();
      // compute raw delta
      const rawDx = pt.x - this.selectionDragStart.x;
      const rawDy = pt.y - this.selectionDragStart.y;

      // determine grid snapping
      let gridStep = 0;
      if (this.xGrid.length > 1) {
        gridStep = Math.abs(this.xGrid[1] - this.xGrid[0]);
      } else if (this.viewPortWidth) {
        gridStep = this.viewPortWidth / 10;
      }

      // modifiers: alt -> no snap; shift -> 10% grid; ctrl -> 1/3 grid; default -> grid
      let snapSize = gridStep;
      if (event instanceof MouseEvent) {
        if (event.altKey) snapSize = 0;
        else if (event.shiftKey) snapSize = gridStep * 0.1;
        else if (event.ctrlKey) snapSize = gridStep / 3;
      }

      let dx = rawDx;
      let dy = rawDy;
      if (snapSize && snapSize > 0) {
        dx = Math.round(rawDx / snapSize) * snapSize;
        dy = Math.round(rawDy / snapSize) * snapSize;
      }

      // apply move to selected items using stored original values
      this.selectedIndices.forEach(idx => {
        const orig = this.selectionOriginalValues.get(idx);
        if (!orig) return;
        // reset values to original copy
        this.parsedPath!.path[idx].values = orig.slice();
        // translate using force=true to move all coords
        this.parsedPath!.path[idx].translate(dx, dy, true);
      });

      // refresh positions and notify change
      this.parsedPath.refreshAbsolutePositions();
      this.afterModelChange.emit();
        this.selectedIndicesChange.emit(this.selectedIndices);

        return;
      }

    // fallback: previous logic for images, points and panning
    if (this.draggedPoint || this.draggedEvt || this.draggedImage) {

      if (!this.dragWithoutClick && event instanceof MouseEvent && event.buttons === 0) {
        // Stop dragging if click is not maintained anymore.
        this.stopDrag();
        return;
      }

      event.stopPropagation();
      if (this.draggedImage && this.draggedEvt) {
        const oriPt = this.eventToLocation(this.draggedEvt);
        /* eslint-disable no-bitwise */
        if (this.draggedImageType & 0b0001) {
          this.draggedImage.x1 += (pt.x - oriPt.x);
        }
        if (this.draggedImageType & 0b0010) {
          this.draggedImage.y1 += (pt.y - oriPt.y);
        }
        if (this.draggedImageType & 0b0100) {
          this.draggedImage.x2 += (pt.x - oriPt.x);
        }
        if (this.draggedImageType & 0b1000) {
          this.draggedImage.y2 += (pt.y - oriPt.y);
        }
        /* eslint-enable no-bitwise */
        this.draggedEvt = event;

      } else if (this.draggedPoint && this.parsedPath) {
        const decimals = event.ctrlKey ? (this.decimals ? 0 : 3) : this.decimals;
        pt.x = parseFloat(pt.x.toFixed(decimals));
        pt.y = parseFloat(pt.y.toFixed(decimals));
        this.parsedPath.setLocation(this.draggedPoint, pt as Point);
        if (this.draggedIsNew) {
          const previousIdx = this.parsedPath.path.indexOf(this.draggedPoint.itemReference) - 1;
          if (previousIdx >= 0) {
            this.draggedPoint.itemReference.resetControlPoints(this.parsedPath.path[previousIdx]);
          }
        }
        this.afterModelChange.emit();
        this.draggedEvt = null;
        this.setCursorPosition({...pt, decimals});
      } else if(this.draggedEvt) {
        this.wasCanvasDragged = true;
        this.hoverPosition.emit(undefined);

        const pinchToZoom = this.pinchToZoom(this.draggedEvt, event);
        if (pinchToZoom !== null){
          const w = pinchToZoom.zoom * this.viewPortWidth;
          const h = pinchToZoom.zoom * this.viewPortHeight;
          const x = this.viewPortX + pinchToZoom.delta.x + (pinchToZoom.center.x - this.viewPortX) * (1 - pinchToZoom.zoom);
          const y = this.viewPortY + pinchToZoom.delta.y + (pinchToZoom.center.y - this.viewPortY) * (1 - pinchToZoom.zoom);
          this.viewPort.emit({x, y, w, h});
        } else {
          const oriPt = this.eventToLocation(this.draggedEvt);
          this.viewPort.emit({
            x: this.viewPortX + (oriPt.x - pt.x), y: this.viewPortY + (oriPt.y - pt.y),
            w: this.viewPortWidth, h: this.viewPortHeight
          });
        }
        this.draggedEvt = event;
      }
    }
  }

  getPathString(idx: number): string {
    if (!this.parsedPath || !this.parsedPath.path || !this.parsedPath.path[idx]) return '';
    return this.parsedPath.path[idx].asStandaloneString();
  }

  setCursorPosition(location?: {x: number, y: number, decimals?: number}) {
    this.cursorPosition.emit(location);
  }
}
