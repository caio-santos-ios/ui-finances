import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BreadcrumbComponent } from 'src/app/shared/components/breadcrumb/breadcrumb.component';
import { ButtonComponent } from 'src/app/shared/components/button/button.component';
import { Dialog } from '@angular/cdk/dialog';
import { OperationModalComponent } from '../components/modal/operation-modal.component';
import { ResetPagination, TPagination } from 'src/app/shared/models/pagination';
import { api } from 'src/app/shared/api/api';
import Swal from 'sweetalert2';
import { MyFinance } from 'src/app/core/utils/my-finance.util';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';

@Component({
  selector: 'app-operation',
  templateUrl: './operation.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [CommonModule, FormsModule, BreadcrumbComponent, ButtonComponent, MoneyPipe],
})
export class OperationComponent extends MyFinance implements OnInit {
  constructor(
    private dialog: Dialog,
  ) {
    super();
  }

  pagination: TPagination = ResetPagination;
  totalPages: any[] = [];
  categories: any[] = [];
  banks: any[] = [];
  loading = true;
  showFilters = false;
  filters = {
    description: '',
    categoryId: '',
    subcategoryIds: [] as string[],
    bankId: '',
    type: '',
    startDate: '',
    endDate: '',
  };
  sortColumn: string = '';
  sortDirection: 'asc' | 'desc' | '' = '';
  selectionMode = false;
  selectedIds = new Set<string>();
  isBulkDeleting = false;
  isExportingExcel = false;

  get allOnPageSelected(): boolean {
    const items = this.pagination.data || [];
    return items.length > 0 && items.every((item: any) => this.selectedIds.has(item.id));
  }

  toggleSelectionMode(): void {
    this.selectionMode = !this.selectionMode;
    if (!this.selectionMode) {
      this.selectedIds.clear();
    }
    this.cdr.markForCheck();
  }

  toggleSelectItem(id: string): void {
    if (this.selectedIds.has(id)) {
      this.selectedIds.delete(id);
    } else {
      this.selectedIds.add(id);
    }
    this.cdr.markForCheck();
  }

  toggleSelectAllOnPage(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const items = this.pagination.data || [];
    for (const item of items) {
      if (checked) {
        this.selectedIds.add(item.id);
      } else {
        this.selectedIds.delete(item.id);
      }
    }
    this.cdr.markForCheck();
  }

  async bulkDeleteConfirm(): Promise<void> {
    const ids = Array.from(this.selectedIds);
    if (ids.length === 0 || this.isBulkDeleting) return;

    const result = await Swal.fire({
      title: `Excluir ${ids.length} ${ids.length === 1 ? 'operação' : 'operações'}?`,
      text: `Deseja realmente excluir ${ids.length === 1 ? 'a operação selecionada' : `as ${ids.length} operações selecionadas`}?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Excluir',
      cancelButtonText: 'Cancelar',
      customClass: {
        popup: 'bg-card text-foreground border border-border rounded-xl shadow-2xl',
        title: 'text-foreground font-semibold',
        htmlContainer: 'text-muted-foreground',
        confirmButton: 'bg-rose-600 text-white font-semibold px-4 py-2 rounded-lg transition-opacity hover:opacity-90',
        cancelButton: 'bg-muted text-muted-foreground font-semibold px-4 py-2 rounded-lg transition-opacity hover:opacity-90',
        actions: 'gap-2',
      },
      buttonsStyling: false,
    });
    if (!result.isConfirmed) return;

    this.isBulkDeleting = true;
    this.cdr.markForCheck();
    try {
      await Promise.all(ids.map((id) => api.delete(`/operations/${id}`)));
      const deletedCount = ids.length;
      this.selectedIds.clear();
      this.selectionMode = false;
      this.toastSuccess(`${deletedCount} ${deletedCount === 1 ? 'operação excluída' : 'operações excluídas'} com sucesso.`);

      const remainingOnPage = (this.pagination.data || []).filter((x: any) => !ids.includes(x.id)).length;
      const targetPage = remainingOnPage === 0 && this.pagination.currentPage > 1
        ? this.pagination.currentPage - 1
        : (this.pagination.currentPage || 1);
      await this.loadData(targetPage);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isBulkDeleting = false;
      this.cdr.markForCheck();
    }
  }

  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.loadSelects(),
      this.loadData(1),
    ]);
  }

  async loadSelects(): Promise<void> {
    try {
      const [categoriesRes, banksRes] = await Promise.all([
        api.get('/categories/tree'),
        api.get('/banks/select?deleted=false'),
      ]);
      this.categories = categoriesRes.data?.data ?? [];
      this.banks = banksRes.data?.data ?? [];
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  get filterSubcategories(): any[] {
    if (!this.filters.categoryId) return [];
    const cat = this.categories.find((c) => c.id === this.filters.categoryId);
    return cat?.subcategories ?? [];
  }

  onFilterCategoryChange(): void {
    this.filters.subcategoryIds = [];
  }

  isFilterSubcategorySelected(id: string): boolean {
    return this.filters.subcategoryIds.includes(id);
  }

  toggleFilterSubcategory(id: string): void {
    const idx = this.filters.subcategoryIds.indexOf(id);
    if (idx >= 0) {
      this.filters.subcategoryIds = this.filters.subcategoryIds.filter((s) => s !== id);
    } else {
      this.filters.subcategoryIds = [...this.filters.subcategoryIds, id];
    }
    this.cdr.markForCheck();
  }

  toggleFilters(): void {
    this.showFilters = !this.showFilters;
  }

  async applyFilters(): Promise<void> {
    await this.loadData(1);
  }

  async clearFilters(): Promise<void> {
    this.filters = {
      description: '',
      categoryId: '',
      subcategoryIds: [],
      bankId: '',
      type: '',
      startDate: '',
      endDate: '',
    };
    await this.loadData(1);
  }

  private buildFilterParams(): URLSearchParams {
    const params = new URLSearchParams({
      deleted: 'false',
    });

    if (this.filters.description.trim()) params.append('regex$description', this.filters.description.trim());
    if (this.filters.categoryId) params.append('categoryId', this.filters.categoryId);
    if (this.filters.subcategoryIds.length > 0) {
      params.append('subcategoryIds', this.filters.subcategoryIds.join(','));
    }
    if (this.filters.bankId) params.append('bankId', this.filters.bankId);
    if (this.filters.type) params.append('type', this.filters.type);
    if (this.filters.startDate) params.append('gte$createdAt', this.filters.startDate);
    if (this.filters.endDate) params.append('lte$createdAt', this.filters.endDate);
    if (this.sortColumn && this.sortDirection) {
      params.append('orderBy', this.sortColumn);
      params.append('sort', this.sortDirection);
    }

    return params;
  }

  async exportExcel(): Promise<void> {
    if (this.isExportingExcel) return;
    this.isExportingExcel = true;
    this.cdr.markForCheck();
    try {
      const params = this.buildFilterParams();
      const response = await api.get(`/operations/export?${params.toString()}`, {
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const today = new Date().toISOString().split('T')[0];
      a.download = `Operacoes_${today}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      this.toastSuccess('Operações exportadas para Excel com sucesso!');
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isExportingExcel = false;
      this.cdr.markForCheck();
    }
  }

  async loadData(page: number) {
    this.loading = true;
    this.cdr.markForCheck();
    try {
      const params = this.buildFilterParams();
      params.set('pageNumber', String(page));
      params.set('pageSize', '10');

      const { data } = await api.get(`/operations?${params.toString()}`);
      this.pagination = data.data;
      const count = Number(this.pagination.totalPages) || 0;
      this.totalPages = Array.from({ length: count }, (_, i) => i + 1);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  onPageChange(page: number) {
    if (page < 1 || page > this.pagination.totalPages || page === this.pagination.currentPage) return;
    this.loadData(page);
  }

  onSort(column: string) {
    this.sortDirection =
      this.sortColumn === column && this.sortDirection === 'asc' ? 'desc' : 'asc';
    this.sortColumn = column;
    this.loadData(1);
  }

  get pages(): (number | '...')[] {
    const { currentPage: c, totalPages: t } = this.pagination;

    if (t <= 7) return Array.from({ length: t }, (_, i) => i + 1);

    let start = Math.max(2, c - 1);
    let end = Math.min(t - 1, c + 1);
    if (c <= 3) end = 4;
    if (c >= t - 2) start = t - 3;

    const pages: (number | '...')[] = [1];
    if (start > 2) pages.push('...');
    for (let i = start; i <= end; i++) pages.push(i);
    if (end < t - 1) pages.push('...');
    pages.push(t);

    return pages;
  }

  duplicatingId: string | null = null;

  async duplicateOperation(item: any) {
    if (!item?.id || this.duplicatingId) return;

    const result = await Swal.fire({
      title: 'Duplicar operação?',
      text: 'Deseja realmente duplicar a operação?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Duplicar',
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

    this.duplicatingId = item.id;
    this.cdr.markForCheck();
    try {
      const now = new Date();
      const fallbackDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${now.toTimeString().slice(0, 5)}:00Z`;

      const body = {
        type: item.type,
        categoryId: item.categoryId || '',
        subcategoryId: item.subcategoryId || null,
        subcategoryIds: Array.isArray(item.subcategoryIds) && item.subcategoryIds.length > 0
          ? item.subcategoryIds
          : (item.subcategoryId ? [item.subcategoryId] : []),
        bankId: item.bankId || '',
        destinationBankId: item.destinationBankId || '',
        value: Number(item.value) || 0,
        createdAt: item.createdAt || fallbackDate,
        description: item.description || '',
        repeat: !!item.repeat,
        planned: !!item.planned,
        thirdParty: !!item.thirdParty,
        allocations: Array.isArray(item.allocations) ? item.allocations : [],
        recurrence: item.repeat ? (item.recurrence || '') : '',
        payeeName: item.payeeName || '',
        payeeDocument: item.payeeDocument || '',
      };

      await api.post('/operations', body);
      this.toastSuccess('Operação duplicada com sucesso.');
      await this.loadData(this.pagination.currentPage || 1);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.duplicatingId = null;
      this.cdr.markForCheck();
    }
  }

  async openModal(id: string = '') {
    const ref = this.dialog.open(OperationModalComponent, { data: { id } });

    ref.closed.subscribe(async (result) => {
      if (result) {
        await this.loadData(this.pagination.currentPage || 1);
      }
    });
  }

  async deleteConfirm(id: string) {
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
      const isLastItemOnPage = this.pagination.data?.length === 1;
      const targetPage = isLastItemOnPage && this.pagination.currentPage > 1
        ? this.pagination.currentPage - 1
        : (this.pagination.currentPage || 1);
      await this.loadData(targetPage);
    } catch (error) {
      this.normalizeErr(error);
    }
  }

  normalizeMaxText(text: string, max: number) {
    if (!text) return '';
    return text.length > max ? `${text.slice(0, max)}...` : text;
  }
}
