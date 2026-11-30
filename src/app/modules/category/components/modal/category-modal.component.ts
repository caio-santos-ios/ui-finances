import { ChangeDetectionStrategy, Component, Inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ButtonComponent } from 'src/app/shared/components/button/button.component';
import { api } from 'src/app/shared/api/api';
import { MyFinance } from 'src/app/core/utils/my-finance.util';

export interface CategoryModalData {
  id?: string;
  parentId?: string;
  parentType?: string;
}

@Component({
  selector: 'app-category-modal',
  templateUrl: './category-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [CommonModule, ButtonComponent, FormsModule, ReactiveFormsModule],
})
export class CategoryModalComponent extends MyFinance implements OnInit {
  form!: FormGroup;
  category: any = {};
  allCategories: any[] = [];
  isSubcategory = false;
  isLoading = false;

  constructor(
    private dialog: DialogRef,
    @Inject(DIALOG_DATA) public dialogData: CategoryModalData,
  ) {
    super();
  }

  get isEdit(): boolean {
    return !!this.dialogData?.id;
  }

  get availableParentCategories(): any[] {
    const currentType = (this.form?.getRawValue()?.type || '').toLowerCase();
    return this.allCategories.filter(
      (c) =>
        !c.parentId &&
        c.id !== this.dialogData?.id &&
        (!currentType || (c.type || '').toLowerCase() === currentType),
    );
  }

  async ngOnInit(): Promise<void> {
    const initialParentId = this.dialogData?.parentId || '';
    const initialType = (this.dialogData?.parentType || 'expense').toLowerCase();
    this.isSubcategory = !!initialParentId;

    this.form = this.formBuilder.group({
      name: ['', [Validators.required]],
      type: [initialType, [Validators.required]],
      parentId: [initialParentId],
      lifeCostClass: ['DISCRETIONARY'],
      lifeCostRecurrence: ['VARIABLE'],
      irTreatment: ['NONE'],
      irSubtype: [''],
    });

    if (initialParentId) {
      this.form.get('type')?.disable({ emitEvent: false });
    }

    await this.loadParentCategories();

    if (this.dialogData?.id) {
      await this.getById(this.dialogData.id);
    }

    this.form.get('parentId')?.valueChanges.subscribe((parentId) => {
      this.syncTypeWithParent(parentId);
    });

    this.form.get('type')?.valueChanges.subscribe(() => {
      if (this.isSubcategory) {
        const selectedParentId = this.form.get('parentId')?.value;
        const stillValid = this.availableParentCategories.some((c) => c.id === selectedParentId);
        if (!stillValid) {
          this.form.patchValue({ parentId: '' }, { emitEvent: false });
        }
      }
      this.cdr.markForCheck();
    });
  }

  async loadParentCategories(): Promise<void> {
    try {
      const { data } = await api.get('/categories/select?deleted=false');
      this.allCategories = data?.data ?? [];
      if (this.form.get('parentId')?.value) {
        this.syncTypeWithParent(this.form.get('parentId')?.value);
      }
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  onToggleSubcategory(checked: boolean): void {
    this.isSubcategory = checked;
    if (!checked) {
      this.form.patchValue({ parentId: '' }, { emitEvent: false });
      this.form.get('type')?.enable({ emitEvent: false });
    } else if (this.form.get('parentId')?.value) {
      this.syncTypeWithParent(this.form.get('parentId')?.value);
    }
    this.cdr.markForCheck();
  }

  private syncTypeWithParent(parentId: string): void {
    if (!this.isSubcategory || !parentId) {
      this.form.get('type')?.enable({ emitEvent: false });
      return;
    }

    const parent = this.allCategories.find((c) => c.id === parentId);
    if (parent?.type) {
      this.form.patchValue({ type: parent.type.toLowerCase() }, { emitEvent: false });
      this.form.get('type')?.disable({ emitEvent: false });
    }
    this.cdr.markForCheck();
  }

  async getById(id: string): Promise<void> {
    try {
      const { data } = await api.get(`/categories/${id}`);
      this.category = data.data;
      const parentId = data.data.parentId || '';
      this.isSubcategory = !!parentId;

      this.form.patchValue(
        {
          name: data.data.name,
          type: data.data.type?.toLowerCase(),
          parentId,
          lifeCostClass: data.data.lifeCostClass || 'DISCRETIONARY',
          lifeCostRecurrence: data.data.lifeCostRecurrence || 'VARIABLE',
          irTreatment: data.data.irTreatment || 'NONE',
          irSubtype: data.data.irSubtype || '',
        },
        { emitEvent: false },
      );

      if (parentId) {
        this.form.get('type')?.disable({ emitEvent: false });
      } else {
        this.form.get('type')?.enable({ emitEvent: false });
      }
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  private buildPayload() {
    const raw = this.form.getRawValue();
    return {
      ...raw,
      parentId: this.isSubcategory && raw.parentId ? raw.parentId : null,
    };
  }

  async create(): Promise<void> {
    if (this.isLoading) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toastWarning('Preencha todos os campos obrigatórios.');
      return;
    }
    if (this.isSubcategory && !this.form.get('parentId')?.value) {
      this.toastWarning('Selecione a categoria pai.');
      return;
    }

    try {
      this.isLoading = true;
      await api.post('/categories', this.buildPayload());
      this.toastSuccess(this.isSubcategory ? 'Subcategoria criada com sucesso.' : 'Categoria criada com sucesso.');
      this.dialog.close(true);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  async update(): Promise<void> {
    if (this.isLoading) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toastWarning('Preencha todos os campos obrigatórios.');
      return;
    }
    if (this.isSubcategory && !this.form.get('parentId')?.value) {
      this.toastWarning('Selecione a categoria pai.');
      return;
    }

    try {
      this.isLoading = true;
      await api.put('/categories', { ...this.buildPayload(), id: this.dialogData.id });
      this.toastSuccess('Categoria atualizada com sucesso.');
      this.dialog.close(true);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  close(): void {
    this.dialog.close(false);
  }
}
