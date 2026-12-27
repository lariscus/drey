import { ChangeDetectionStrategy, Component, HostListener, inject } from '@angular/core';
import { Icon, type IconName } from '../icons/icon';
import { ToastService } from './toast.service';

/** Mounts the app's one toast (`ToastService`) bottom left above the status bar; D-211: an `error` toast draws an alert, not the check. */
@Component({
  selector: 'app-toast-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @if (toasts.current(); as toast) {
      <div class="toast" [attr.role]="toast.kind === 'error' ? 'alert' : 'status'">
        @if (toast.kind === 'error') {
          <app-icon class="toast-alert" name="circle-alert" />
        } @else if (toast.icon; as icon) {
          <app-icon class="toast-quiet" [name]="glyph(icon)" />
        } @else {
          <app-icon class="toast-tick" name="check" />
        }
        <span class="toast-text">{{ toast.text }}</span>
        @if (toast.action; as action) {
          <button type="button" class="toast-action" (click)="toasts.runAction()">{{ action.label }}</button>
        }
      </div>
    }
  `,
  styleUrl: './toast-host.css',
})
export class ToastHost {
  protected readonly toasts = inject(ToastService);

  /** As for every icon a plugin names: one that does not exist draws nothing. */
  protected glyph(name: string): IconName {
    return name as IconName;
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.toasts.close();
  }
}
