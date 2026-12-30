import { ChangeDetectionStrategy, Component, Inject, OnInit } from '@angular/core';
import { ButtonComponent } from 'src/app/shared/components/button/button.component';
import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { api } from 'src/app/shared/api/api';
import { MyFinance } from 'src/app/core/utils/my-finance.util';
import { NgxMaskDirective } from 'ngx-mask';
import { MoneyPipe } from 'src/app/shared/pipes/money.pipe';
import Swal from 'sweetalert2';
import {
  ImportNfceModalComponent,
  NfceImportResultDto,
} from '../import-nfce-modal/import-nfce-modal.component';

export interface OperationAllocationItem {
  categoryId: string;
  subcategoryId: string;
  quantity: number;
  amount: any;
  description: string;
}

@Component({
  selector: 'app-operation-modal',
  templateUrl: './operation-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ButtonComponent, FormsModule, ReactiveFormsModule, NgxMaskDirective, MoneyPipe],
})
export class OperationModalComponent extends MyFinance implements OnInit {
  constructor(
    private dialog: DialogRef,
    private dialogService: Dialog,
    @Inject(DIALOG_DATA) public dialogData: { id: string },
  ) {
    super();
  }

  form!: FormGroup;
  operation: any = {};
  activeTab: 'general' | 'allocations' | 'attachments' = 'general';
  categories: any[] = [];
  banks: any[] = [];
  allocations: OperationAllocationItem[] = [];
  attachments: any[] = [];
  isLoading = false;
  isUploadingAttachment = false;
  deletingAttachmentId: string | null = null;
  failedImageIds = new Set<string>();
  tempParentId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  get activeParentId(): string {
    return this.dialogData?.id || this.tempParentId;
  }

  get isEdit() {
    return !!this.dialogData?.id;
  }

  get subcategories(): any[] {
    const parentId = this.form?.value?.categoryId;
    if (!parentId) return [];
    const parent = this.categories.find((c) => c.id === parentId);
    return parent?.subcategories ?? [];
  }

  get isDeductibleCategory(): boolean {
    if (this.form?.value?.type !== 'expense') return false;
    const cat = this.categories.find((c) => c.id === this.form?.value?.categoryId);
    const selectedIds: string[] = this.form?.value?.subcategoryIds || [];
    const hasDeductibleSub = (cat?.subcategories ?? []).some(
      (s: any) => selectedIds.includes(s.id) && s.irTreatment === 'DEDUCTION',
    );
    if (hasDeductibleSub) return true;
    return cat?.irTreatment === 'DEDUCTION';
  }

  isSubcategorySelected(id: string): boolean {
    const ids: string[] = this.form?.value?.subcategoryIds || [];
    return ids.includes(id);
  }

  getSubcategoriesForCategory(categoryId: string): any[] {
    if (!categoryId) return [];
    const parent = this.categories.find((c) => c.id === categoryId);
    return parent?.subcategories ?? [];
  }

  private parseMoneyValue(val: any): number {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    const str = String(val).replace(/R\$\s?/g, '').trim();
    const cleaned = str.includes(',') ? str.replace(/\./g, '').replace(',', '.') : str;
    const num = Number(cleaned);
    return isNaN(num) ? 0 : num;
  }

  get operationValueNumber(): number {
    return this.parseMoneyValue(this.form?.value?.value);
  }

  get totalAllocated(): number {
    return this.allocations.reduce((sum, item) => sum + this.parseMoneyValue(item.amount), 0);
  }

  get allocationDifference(): number {
    return Math.round((this.operationValueNumber - this.totalAllocated) * 100) / 100;
  }

  addAllocationRow(categoryId?: string, subcategoryId: string = ''): void {
    this.allocations = [
      ...this.allocations,
      {
        categoryId: categoryId ?? (this.form?.value?.categoryId || ''),
        subcategoryId,
        quantity: 1,
        amount: '',
        description: '',
      },
    ];
    this.cdr.markForCheck();
  }

  pullFromSelectedSubcategories(): void {
    const selectedSubIds: string[] = this.form?.value?.subcategoryIds || [];
    const defaultCatId = this.form?.value?.categoryId || '';
    if (!selectedSubIds.length) return;

    const existingSubs = new Set(
      this.allocations.map((a) => a.subcategoryId).filter((id) => !!id),
    );
    const added: OperationAllocationItem[] = [];
    for (const subId of selectedSubIds) {
      if (!existingSubs.has(subId)) {
        added.push({
          categoryId: defaultCatId,
          subcategoryId: subId,
          quantity: 1,
          amount: '',
          description: '',
        });
      }
    }
    if (added.length > 0) {
      this.allocations = [...this.allocations, ...added];
      this.cdr.markForCheck();
    }
  }

  onAllocationCategoryChange(row: OperationAllocationItem): void {
    row.subcategoryId = '';
  }

  openImportNfceModal(): void {
    const ref = this.dialogService.open<NfceImportResultDto | null>(ImportNfceModalComponent);
    ref.closed.subscribe(async (result) => {
      if (!result) return;
      await this.applyImportedNfce(result);
    });
  }

  private async applyImportedNfce(result: NfceImportResultDto): Promise<void> {
    const wasExpense = this.form.value.type === 'expense';
    const now = new Date();
    const currentDate = now.toISOString().split('T')[0];
    const currentTime = now.toTimeString().slice(0, 5);

    let createdAt = currentDate;
    let time = currentTime;
    if (result.issuedAt) {
      const [datePart, timeFull] = String(result.issuedAt).split('T');
      if (datePart) createdAt = datePart;
      if (timeFull) time = timeFull.slice(0, 5);
    }

    this.form.patchValue(
      {
        type: 'expense',
        categoryId: '',
        subcategoryIds: [],
        bankId: '',
        destinationBankId: '',
        value: result.totalValue > 0 ? result.totalValue.toFixed(2).replace('.', ',') : '',
        createdAt,
        time,
        description: result.issuerName || '',
        repeat: false,
        planned: false,
        thirdParty: false,
        recurrence: '',
        payeeName: '',
        payeeDocument: '',
      },
      { emitEvent: false }
    );

    if (!wasExpense) {
      await this.getCategories();
    }

    this.allocations = (result.items || []).map((item) => ({
      categoryId: '',
      subcategoryId: '',
      quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
      amount: Number(item.totalPrice || 0).toFixed(2).replace('.', ','),
      description: item.description || '',
    }));

    this.activeTab = 'allocations';
    this.cdr.markForCheck();
  }

  async removeAllocationRow(index: number): Promise<void> {
    const result = await Swal.fire({
      title: 'Remover item do rateio?',
      text: 'Deseja realmente remover este item do rateio?',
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

    this.allocations = this.allocations.filter((_, i) => i !== index);
    this.cdr.markForCheck();
  }

  toggleSubcategory(id: string): void {
    const current: string[] = [...(this.form?.value?.subcategoryIds || [])];
    const idx = current.indexOf(id);
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.push(id);
    }
    this.form.patchValue({ subcategoryIds: current }, { emitEvent: false });
    this.cdr.markForCheck();
  }

  async ngOnInit(): Promise<void> {
    const now = new Date();
    const currentDate = now.toISOString().split('T')[0];
    const currentTime = now.toTimeString().slice(0, 5);

    this.form = this.formBuilder.group({
      type: ['income', [Validators.required]],
      categoryId: [''],
      subcategoryIds: [[] as string[]],
      bankId: ['', [Validators.required]],
      destinationBankId: [''],
      value: ['', [Validators.required]],
      createdAt: [currentDate, [Validators.required]],
      time: [currentTime, [Validators.required]],
      description: ['', [Validators.required]],
      repeat: [false],
      planned: [false],
      thirdParty: [false],
      recurrence: [''],
      payeeName: [''],
      payeeDocument: [''],
    });

    await this.getBanks();
    if (this.dialogData?.id) {
      await Promise.all([
        this.getById(this.dialogData.id),
        this.loadAttachments(this.dialogData.id),
      ]);
    } else {
      await this.getCategories();
    }

    this.form.get('type')?.valueChanges.subscribe(async (type) => {
      this.form.patchValue({ categoryId: '', subcategoryIds: [], destinationBankId: '' }, { emitEvent: false });
      if (type !== 'transfer') {
        await this.getCategories();
      } else {
        this.form.patchValue({ repeat: false, recurrence: '' }, { emitEvent: false });
        this.categories = [];
        this.cdr.markForCheck();
      }
    });

    this.form.get('categoryId')?.valueChanges.subscribe(() => {
      this.form.patchValue({ subcategoryIds: [] }, { emitEvent: false });
      this.cdr.markForCheck();
    });

    this.form.get('repeat')?.valueChanges.subscribe((repeat) => {
      if (repeat && !this.form.value.recurrence) {
        this.form.patchValue({ recurrence: 'monthly' }, { emitEvent: false });
      } else if (!repeat) {
        this.form.patchValue({ recurrence: '' }, { emitEvent: false });
      }
      this.cdr.markForCheck();
    });
  }

  async getById(id: string) {
    try {
      const { data } = await api.get(`/operations/${id}`);
      this.operation = data.data;
      this.form.patchValue({ type: this.operation.type }, { emitEvent: false });
      if (this.operation.type !== 'transfer') {
        await this.getCategories();
      }
      const [datePart, timeFull] = (this.operation.createdAt || '').split('T');
      const timePart = timeFull ? timeFull.slice(0, 5) : '00:00';
      const subIds: string[] = Array.isArray(this.operation.subcategoryIds) && this.operation.subcategoryIds.length > 0
        ? this.operation.subcategoryIds
        : (this.operation.subcategoryId ? [this.operation.subcategoryId] : []);
      this.form.patchValue(
        {
          ...this.operation,
          categoryId: this.operation.categoryId || '',
          subcategoryIds: subIds,
          bankId: this.operation.bankId || '',
          destinationBankId: this.operation.destinationBankId || '',
          createdAt: datePart,
          time: timePart,
          repeat: !!this.operation.repeat,
          planned: !!this.operation.planned,
          thirdParty: !!this.operation.thirdParty,
          recurrence: this.operation.recurrence || '',
          payeeName: this.operation.payeeName || '',
          payeeDocument: this.operation.payeeDocument || '',
        },
        { emitEvent: false }
      );
      this.allocations = Array.isArray(this.operation.allocations)
        ? this.operation.allocations.map((a: any) => ({
            categoryId: a.categoryId || '',
            subcategoryId: a.subcategoryId || '',
            quantity: Number(a.quantity) > 0 ? Number(a.quantity) : 1,
            amount: a.amount ?? '',
            description: a.description || '',
          }))
        : [];
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  async getCategories() {
    try {
      if (this.form.value.type === 'transfer') {
        this.categories = [];
        return;
      }
      const { data } = await api.get(`/categories/tree?type=${this.form.value.type}`);
      this.categories = data.data ?? [];
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  async getBanks() {
    try {
      const { data } = await api.get(`/banks/select?deleted=false`);
      this.banks = data.data;
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  async loadAttachments(parentId: string) {
    try {
      const { data } = await api.get(`/attachments/select?deleted=false&parent=operations&parentId=${encodeURIComponent(parentId)}`);
      this.attachments = data?.data ?? [];
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  async onFilesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (files.length === 0 || this.isUploadingAttachment) return;

    this.isUploadingAttachment = true;
    this.cdr.markForCheck();
    let uploadedCount = 0;

    try {
      for (const file of files) {
        if (file.size > 15 * 1024 * 1024) {
          this.toastWarning(`"${file.name}" excede o limite máximo de 15 MB.`);
          continue;
        }

        const formData = new FormData();
        formData.append('file', file);
        formData.append('parent', 'operations');
        formData.append('parentId', this.activeParentId);

        const { data } = await api.post('/attachments', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: 60000,
        });

        if (data?.data) {
          this.attachments = [data.data, ...this.attachments];
          uploadedCount++;
        }
      }

      if (uploadedCount > 0) {
        this.toastSuccess(uploadedCount === 1 ? 'Anexo enviado com sucesso.' : `${uploadedCount} anexos enviados com sucesso.`);
      }
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isUploadingAttachment = false;
      this.cdr.markForCheck();
    }
  }

  async deleteAttachment(att: any) {
    if (!att?.id || this.deletingAttachmentId) return;

    const result = await Swal.fire({
      title: 'Excluir anexo?',
      text: `Deseja realmente excluir o anexo "${this.getAttachmentName(att)}"?`,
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

    this.deletingAttachmentId = att.id;
    this.cdr.markForCheck();
    try {
      await api.delete(`/attachments/${att.id}`);
      this.attachments = this.attachments.filter((a) => a.id !== att.id);
      this.toastSuccess('Anexo removido.');
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.deletingAttachmentId = null;
      this.cdr.markForCheck();
    }
  }

  isImageAttachment(att: any): boolean {
    if (att?.id && this.failedImageIds.has(att.id)) return false;
    const target = String(att?.uri || att?.fileName || '').toLowerCase();
    if (/\.(heic|heif)(\?|$)/.test(target)) return false;
    const ct = String(att?.contentType || '').toLowerCase();
    if (ct.startsWith('image/') && !ct.includes('heic') && !ct.includes('heif')) return true;
    return /\.(jpg|jpeg|png|webp|gif|bmp)(\?|$)/.test(target);
  }

  isHeicOrFallbackImage(att: any): boolean {
    if (att?.id && this.failedImageIds.has(att.id)) return true;
    const ct = String(att?.contentType || '').toLowerCase();
    const target = String(att?.fileName || att?.uri || '').toLowerCase();
    return ct.startsWith('image/') || /\.(heic|heif|jpg|jpeg|png|webp|gif|bmp)(\?|$)/.test(target);
  }

  onImageError(id: string): void {
    if (id) {
      this.failedImageIds.add(id);
      this.cdr.markForCheck();
    }
  }

  isPdfAttachment(att: any): boolean {
    const ct = String(att?.contentType || '').toLowerCase();
    if (ct === 'application/pdf') return true;
    const target = String(att?.fileName || att?.uri || '').toLowerCase();
    return /\.pdf(\?|$)/.test(target);
  }

  getAttachmentName(att: any): string {
    if (att?.fileName) return att.fileName;
    const uri = String(att?.uri || '');
    const parts = uri.split('/');
    return decodeURIComponent(parts[parts.length - 1] || 'Anexo');
  }

  formatFileSize(bytes: number): string {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  private buildPayload(includeTempParent: boolean = false) {
    const body = { ...this.form.value };
    if (!body.value) body.value = 0;
    if (!body.repeat) body.recurrence = '';
    if (body.type !== 'expense') {
      body.planned = false;
      body.thirdParty = false;
    }
    const subIds: string[] = body.type !== 'transfer' && Array.isArray(body.subcategoryIds)
      ? body.subcategoryIds.filter((x: string) => !!x)
      : [];
    body.subcategoryIds = subIds;
    body.subcategoryId = subIds.length > 0 ? subIds[0] : null;
    body.allocations = body.type !== 'transfer'
      ? this.allocations
          .filter((a) => a.categoryId || a.subcategoryId)
          .map((a) => ({
            categoryId: a.categoryId || body.categoryId || '',
            subcategoryId: a.subcategoryId || null,
            quantity: Number(a.quantity) > 0 ? Number(a.quantity) : 1,
            amount: this.parseMoneyValue(a.amount),
            description: (a.description || '').trim() || null,
          }))
      : [];
    if (includeTempParent && this.attachments.length > 0) {
      body.parentId = this.tempParentId;
    }
    const time = body.time || '00:00';
    body.createdAt = `${body.createdAt}T${time}:00Z`;
    delete body.time;
    return body;
  }

  async create() {
    if (this.isLoading) return;
    this.isLoading = true;
    try {
      const body = this.buildPayload(true);
      await api.post('/operations', body);
      this.dialog.close(true);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  async update() {
    if (this.isLoading) return;
    this.isLoading = true;
    try {
      const body = this.buildPayload();
      await api.put('/operations', { ...body, id: this.dialogData.id });
      this.dialog.close(true);
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  close() {
    this.dialog.close(false);
  }
}
