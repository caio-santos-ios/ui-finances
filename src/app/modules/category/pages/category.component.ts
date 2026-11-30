import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Dialog } from '@angular/cdk/dialog';
import Swal from 'sweetalert2';
import { BreadcrumbComponent } from 'src/app/shared/components/breadcrumb/breadcrumb.component';
import { ButtonComponent } from 'src/app/shared/components/button/button.component';
import { CategoryModalComponent } from '../components/modal/category-modal.component';
import { BankOperationsModalComponent } from 'src/app/modules/bank/components/bank-operations-modal/bank-operations-modal.component';
import { api } from 'src/app/shared/api/api';
import { MyFinance } from 'src/app/core/utils/my-finance.util';

@Component({
  selector: 'app-category',
  templateUrl: './category.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [CommonModule, FormsModule, BreadcrumbComponent, ButtonComponent],
})
export class CategoryComponent extends MyFinance implements OnInit {
  constructor(private dialog: Dialog) {
    super();
  }

  categories: any[] = [];
  expandedIds = new Set<string>();
  loading = true;
  showFilters = false;
  filters = {
    name: '',
    type: '',
    startDate: '',
    endDate: '',
  };
  sortColumn: string = '';
  sortDirection: 'asc' | 'desc' | '' = '';

  get hasActiveFilters(): boolean {
    return !!(
      this.filters.name.trim() ||
      this.filters.type ||
      this.filters.startDate ||
      this.filters.endDate
    );
  }

  get totalSubcategoriesCount(): number {
    return this.categories.reduce((acc, c) => acc + (c.subcategories?.length || 0), 0);
  }

  async ngOnInit(): Promise<void> {
    await this.loadData();
  }

  toggleFilters(): void {
    this.showFilters = !this.showFilters;
  }

  async applyFilters(): Promise<void> {
    await this.loadData();
  }

  async clearFilters(): Promise<void> {
    this.filters = {
      name: '',
      type: '',
      startDate: '',
      endDate: '',
    };
    await this.loadData();
  }

  toggleExpand(id: string): void {
    if (this.expandedIds.has(id)) {
      this.expandedIds.delete(id);
    } else {
      this.expandedIds.add(id);
    }
    this.cdr.markForCheck();
  }

  isExpanded(id: string): boolean {
    return this.hasActiveFilters || this.expandedIds.has(id);
  }

  async loadData(): Promise<void> {
    this.loading = true;
    this.cdr.markForCheck();
    try {
      const params = new URLSearchParams();
      if (this.filters.name.trim()) params.append('name', this.filters.name.trim());
      if (this.filters.type) params.append('type', this.filters.type);
      if (this.filters.startDate) params.append('startDate', this.filters.startDate);
      if (this.filters.endDate) params.append('endDate', this.filters.endDate);

      const query = params.toString();
      const { data } = await api.get(`/categories/tree${query ? '?' + query : ''}`);
      this.categories = data?.data ?? [];

      if (this.sortColumn && this.categories.length) {
        const inverted = this.sortDirection === 'desc' ? 'asc' : 'desc';
        this.categories = this.sortData(this.categories, this.sortColumn, this.sortColumn, inverted).list;
      }
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  onSort(column: string): void {
    if (!this.categories.length) return;
    const res = this.sortData(this.categories, column, this.sortColumn, this.sortDirection);
    this.categories = res.list;
    this.sortColumn = res.column;
    this.sortDirection = res.direction;
    this.cdr.markForCheck();
  }

  openOperationsModal(item: any, isSubcategory: boolean = false): void {
    this.dialog.open(BankOperationsModalComponent, {
      data: isSubcategory
        ? {
            subcategoryId: item.id,
            title: item.parentName ? `${item.parentName} › ${item.name}` : item.name,
          }
        : {
            categoryId: item.id,
            title: item.name,
          },
    });
  }

  async openModal(id: string = '', parentId: string = '', parentType: string = ''): Promise<void> {
    const ref = this.dialog.open(CategoryModalComponent, {
      data: { id, parentId, parentType },
    });

    ref.closed.subscribe(async (result) => {
      if (result) {
        await this.loadData();
      }
    });
  }

  async deleteConfirm(id: string, isSubcategory: boolean = false): Promise<void> {
    try {
      const result = await Swal.fire({
        title: isSubcategory ? 'Excluir subcategoria?' : 'Excluir categoria?',
        text: isSubcategory
          ? 'Deseja realmente excluir esta subcategoria?'
          : 'Deseja realmente excluir esta categoria?',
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

      const { data } = await api.delete(`/categories/${id}`);
      this.toastSuccess(data?.message || 'Categoria excluída com sucesso.');
      await this.loadData();
    } catch (error) {
      this.normalizeErr(error);
    }
  }
}
