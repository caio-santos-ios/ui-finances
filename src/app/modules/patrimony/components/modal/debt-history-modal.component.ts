import { ChangeDetectionStrategy, Component, Inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ButtonComponent } from 'src/app/shared/components/button/button.component';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { api } from 'src/app/shared/api/api';
import { MyFinance } from 'src/app/core/utils/my-finance.util';
import { NgxMaskDirective } from 'ngx-mask';
import { MoneyPipe } from 'src/app/shared/pipes/money.pipe';
import Swal from 'sweetalert2';

@Component({
  selector: 'app-debt-history-modal',
  templateUrl: './debt-history-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [CommonModule, ButtonComponent, FormsModule, ReactiveFormsModule, NgxMaskDirective, MoneyPipe],
})
export class DebtHistoryModalComponent extends MyFinance implements OnInit {
  constructor(
    private dialog: DialogRef,
    @Inject(DIALOG_DATA) public dialogData: { debt: any },
  ) {
    super();
  }

  form!: FormGroup;
  payments: any[] = [];
  banks: any[] = [];
  isLoading = false;
  isSaving = false;
  showAddForm = false;
  editingId: string | null = null;
  attachments: any[] = [];
  attachmentsByPaymentId: Record<string, any[]> = {};
  isUploadingAttachment = false;
  deletingAttachmentId: string | null = null;
  failedImageIds = new Set<string>();
  tempParentId = this.generateTempParentId();

  private generateTempParentId(): string {
    return `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  get activeParentId(): string {
    return this.editingId || this.tempParentId;
  }

  get debt() {
    return this.dialogData?.debt ?? {};
  }

  async ngOnInit(): Promise<void> {
    const today = new Date().toISOString().split('T')[0];
    const defaultAmount = this.debt.installmentAmount > 0
      ? this.debt.installmentAmount
      : this.debt.remainingAmount;

    this.form = this.formBuilder.group({
      type: ['installment', [Validators.required]],
      amount: [defaultAmount, [Validators.required]],
      interest: [0],
      installmentsCount: [1, [Validators.min(0)]],
      bankId: [this.debt.bankId || ''],
      createExpenseOperation: [true],
      paymentDate: [today, [Validators.required]],
      note: [''],
    });

    this.form.get('type')?.valueChanges.subscribe((type) => {
      if (type === 'amortization') {
        this.form.patchValue({ installmentsCount: 0 });
      } else {
        this.form.patchValue({ installmentsCount: 1 });
      }
    });

    await Promise.all([this.loadPayments(), this.loadBanks()]);
  }

  private parseMoney(val: any): number {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    const str = String(val).replace(/R\$\s?/g, '').trim();
    const cleaned = str.includes(',') ? str.replace(/\./g, '').replace(',', '.') : str;
    const num = Number(cleaned);
    return isNaN(num) ? 0 : num;
  }

  get totalAmount(): number {
    if (!this.form) return 0;
    const amount = this.parseMoney(this.form.get('amount')?.value);
    const interest = this.parseMoney(this.form.get('interest')?.value);
    return Math.round((amount + interest) * 100) / 100;
  }

  private parseDate(val: any): string {
    if (!val || typeof val !== 'string' || !val.trim()) return new Date().toISOString();
    if (val.includes('T')) {
      const d = new Date(val);
      return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
    }
    return `${val}T12:00:00.000Z`;
  }

  async loadBanks() {
    try {
      const { data } = await api.get('/banks/select?deleted=false');
      this.banks = data?.data ?? [];
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.cdr.markForCheck();
    }
  }

  async loadPayments() {
    try {
      this.isLoading = true;
      const [paymentsRes, attachmentsRes] = await Promise.all([
        api.get(`/debts/${this.debt.id}/payments`),
        api.get('/attachments/select?deleted=false&parent=debt-payments').catch(() => ({ data: { data: [] } })),
      ]);

      const rawList = paymentsRes.data?.data ?? (Array.isArray(paymentsRes.data) ? paymentsRes.data : []);
      this.payments = rawList.map((p: any) => ({
        ...p,
        paymentDate: p.paymentDate || p.date,
        remainingAmountAfter: p.newRemainingAmount ?? p.remainingAmountAfter,
      }));
      if (this.payments.length > 0) {
        this.debt.remainingAmount = this.payments[0].newRemainingAmount ?? this.payments[0].remainingAmountAfter;
      }

      const allAttachments = attachmentsRes?.data?.data ?? [];
      const grouped: Record<string, any[]> = {};
      for (const att of allAttachments) {
        if (!att?.parentId) continue;
        if (!grouped[att.parentId]) grouped[att.parentId] = [];
        grouped[att.parentId].push(att);
      }
      this.attachmentsByPaymentId = grouped;
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isLoading = false;
      this.cdr.markForCheck();
    }
  }

  close(result: boolean = false) {
    this.dialog.close(result);
  }

  toggleAddForm() {
    if (this.showAddForm) {
      this.cancelForm();
    } else {
      this.editingId = null;
      this.tempParentId = this.generateTempParentId();
      this.attachments = [];
      const defaultAmount = this.debt.installmentAmount > 0
        ? this.debt.installmentAmount
        : this.debt.remainingAmount;

      this.form.reset({
        type: 'installment',
        amount: defaultAmount,
        interest: 0,
        installmentsCount: 1,
        bankId: this.debt.bankId || '',
        createExpenseOperation: true,
        paymentDate: new Date().toISOString().split('T')[0],
        note: '',
      });
      this.showAddForm = true;
    }
    this.cdr.markForCheck();
  }

  editPayment(item: any) {
    this.editingId = item.id;
    this.showAddForm = true;
    this.attachments = [...(this.attachmentsByPaymentId[item.id] ?? [])];
    const formattedDate = item.date ? item.date.split('T')[0] : new Date().toISOString().split('T')[0];
    this.form.patchValue({
      type: item.type,
      amount: item.amount,
      interest: item.interest || 0,
      installmentsCount: item.installmentsCount,
      bankId: item.bankId || '',
      createExpenseOperation: false,
      paymentDate: formattedDate,
      note: item.note || '',
    });
    this.cdr.markForCheck();
  }

  cancelForm(event?: Event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.editingId = null;
    this.showAddForm = false;
    this.attachments = [];
    this.tempParentId = this.generateTempParentId();
    const defaultAmount = this.debt.installmentAmount > 0
      ? this.debt.installmentAmount
      : this.debt.remainingAmount;

    this.form.reset({
      type: 'installment',
      amount: defaultAmount,
      interest: 0,
      installmentsCount: 1,
      bankId: this.debt.bankId || '',
      createExpenseOperation: true,
      paymentDate: new Date().toISOString().split('T')[0],
      note: '',
    });
    this.cdr.markForCheck();
  }

  async savePayment(event?: Event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!this.showAddForm) return;

    if (this.form.invalid) {
      this.toastWarning('Preencha os campos obrigatórios.');
      return;
    }

    try {
      this.isSaving = true;
      const raw = this.form.value;
      const amount = this.parseMoney(raw.amount);
      const interest = this.parseMoney(raw.interest);
      const payload: any = {
        type: raw.type,
        amount,
        interest,
        installmentsCount: Number(raw.installmentsCount || 0),
        bankId: raw.bankId || null,
        createExpenseOperation: !this.editingId && !!raw.createExpenseOperation,
        paymentDate: this.parseDate(raw.paymentDate),
        note: raw.note || (raw.type === 'amortization' ? 'Amortização avulsa' : `Pagamento de parcela`),
      };
      if (!this.editingId && this.attachments.length > 0) {
        payload.parentId = this.tempParentId;
      }

      if (this.editingId) {
        const { data } = await api.put(`/debts/${this.debt.id}/payments/${this.editingId}`, payload);
        this.toastSuccess(data.message || 'Pagamento atualizado com sucesso!');
      } else {
        const { data } = await api.post(`/debts/${this.debt.id}/payments`, payload);
        this.toastSuccess(data.message || 'Lançamento registrado com sucesso!');
      }

      this.cancelForm();
      await this.loadPayments();
    } catch (error) {
      this.normalizeErr(error);
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }

  async deletePayment(item: any) {
    try {
      const result = await Swal.fire({
        title: 'Excluir pagamento?',
        text: 'Deseja remover este registro? O saldo devedor e parcelas serão recalculados.',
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

      await api.delete(`/debts/${this.debt.id}/payments/${item.id}`);
      this.toastSuccess('Pagamento excluído com sucesso!');
      await this.loadPayments();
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
        formData.append('parent', 'debt-payments');
        formData.append('parentId', this.activeParentId);

        const { data } = await api.post('/attachments', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: 60000,
        });

        if (data?.data) {
          this.attachments = [data.data, ...this.attachments];
          if (this.editingId) {
            this.attachmentsByPaymentId[this.editingId] = [...this.attachments];
          }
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
      if (att.parentId && this.attachmentsByPaymentId[att.parentId]) {
        this.attachmentsByPaymentId[att.parentId] = this.attachmentsByPaymentId[att.parentId].filter((a) => a.id !== att.id);
      }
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
}
