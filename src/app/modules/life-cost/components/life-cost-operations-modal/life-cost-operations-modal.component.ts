import { ChangeDetectionStrategy, Component, Inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { ButtonComponent } from 'src/app/shared/components/button/button.component';
import { MoneyPipe } from 'src/app/shared/pipes/money.pipe';
import { MyFinance } from 'src/app/core/utils/my-finance.util';
import { api } from 'src/app/shared/api/api';
import { OperationModalComponent } from 'src/app/modules/operation/components/modal/operation-modal.component';
import Swal from 'sweetalert2';

export interface LifeCostOperationsModalData {
  year: number;
  month: number;
  monthLabel: string;
  type: string;
  typeLabel: string;
}

@Component({
  selector: 'app-life-cost-operations-modal',
  standalone: true,
  templateUrl: './life-cost-operations-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, ButtonComponent, MoneyPipe],
})
export class LifeCostOperationsModalComponent extends MyFinance implements OnInit {
  operations: any[] = [];
  isLoading = false;
  hasChanged = false;
  sortColumn: string = '';
  sortDirection: 'asc' | 'desc' | '' = '';

  get sortedOperations(): any[] {
    return this.operations || [];
  }

  onSort(column: string): void {
    this.sortDirection =
      this.sortColumn === column && this.sortDirection === 'asc' ? 'desc' : 'asc';
    this.sortColumn = column;
    this.loadOperations();
  }

  constructor(
    private dialogRef: DialogRef<boolean>,
    private dialog: Dialog,
    @Inject(DIALOG_DATA) public data: LifeCostOperationsModalData,
  ) {
    super();
  }

  get totalValue(): number {
    return this.operations.reduce((acc, curr) => acc + (Number(curr.value) || 0), 0);
  }

  ngOnInit(): void {
    this.loadOperations();
  }

  async loadOperations() {
    try {
      this.isLoading = true;
      this.cdr.markForCheck();
      const params: Record<string, any> = {
        year: this.data.year,
        month: this.data.month,
        type: this.data.type,
      };
      if (this.sortColumn && this.sortDirection) {
        params['orderBy'] = this.sortColumn;
        params['sort'] = this.sortDirection;
      }
      const { data } = await api.get('/life-cost/monthly/operations', { params });
      this.operations = data?.data || [];
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  editOperation(id: string): void {
    const ref = this.dialog.open(OperationModalComponent, { data: { id } });
    ref.closed.subscribe(async (result) => {
      if (result) {
        this.hasChanged = true;
        await this.loadOperations();
      }
    });
  }

  async deleteOperation(id: string): Promise<void> {
    try {
      const result = await Swal.fire({
        title: 'Excluir operação?',
        text: 'Deseja realmente excluir a operação?',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Excluir',
        cancelButtonText: 'Cancelar',
        customClass: {
          popup: 'bg-card text-foreground border border-border rounded-xl shadow-2xl',
          title: 'text-foreground font-semibold',
          htmlContainer: 'text-muted-foreground',
          confirmButton: 'bg-primary text-primary-foreground font-semibold px-4 py-2 rounded-lg transition-opacity hover:opacity-90',
          cancelButton: 'bg-muted text-muted-foreground font-semibold px-4 py-2 rounded-lg transition-opacity hover:opacity-90',
          actions: 'gap-2',
        },
        buttonsStyling: false,
      });
      if (!result.isConfirmed) return;

      await api.delete(`/operations/${id}`);
      this.hasChanged = true;
      this.toastSuccess('Operação excluída com sucesso.');
      await this.loadOperations();
    } catch (error) {
      this.normalizeErr(error);
    }
  }

  close() {
    this.dialogRef.close(this.hasChanged);
  }
}
