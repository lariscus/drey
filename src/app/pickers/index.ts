// The picker modules themselves load lazily through PickerService (req-471):
// import them here statically and they land in the initial bundle again.
export { PickerService } from './picker.service';
