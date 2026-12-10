/** Suggestions are disposable. Gestures/clears and newer page generations always win. */
export class CalibrationAssistanceAuthority {
  private generation = 0;
  private questionEdited = false;
  private boxEdited = false;
  private areaAccepted = false;
  private boxUsed = false;
  reset(existingArea = false, existingBox = false) {
    this.generation++;
    this.questionEdited = existingArea;
    this.boxEdited = existingBox;
    this.areaAccepted = false;
    this.boxUsed = false;
    return this.generation;
  }
  editQuestion() {
    this.questionEdited = true;
    this.boxEdited = true;
    this.areaAccepted = false;
  }
  editBox() {
    this.boxEdited = true;
  }
  canSuggestArea(generation: number) {
    return generation === this.generation && !this.questionEdited;
  }
  acceptArea(generation: number) {
    if (!this.canSuggestArea(generation)) return false;
    this.areaAccepted = true;
    return true;
  }
  consumeBox(generation: number) {
    if (
      generation !== this.generation ||
      !this.areaAccepted ||
      this.questionEdited ||
      this.boxEdited ||
      this.boxUsed
    )
      return false;
    this.boxUsed = true;
    return true;
  }
}
