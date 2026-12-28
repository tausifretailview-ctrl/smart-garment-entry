import { useState, useRef, useEffect } from 'react';
import { useWebUsbPrint } from '@/hooks/useWebUsbPrint';
import { Usb } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Slider } from '@/components/ui/slider';
import { Printer, RefreshCw, Download, Wifi, WifiOff, ExternalLink, FileText, Upload, Trash2, Plus, Eye, Settings2 } from 'lucide-react';
import { useQZTray } from '@/hooks/useQZTray';
import { 
  generateTSPLBatchFromTemplate, 
  generateTSPLBatch,
  TSPL_PRESETS, 
  LabelData, 
  TSPLLabelConfig,
  TSPLTemplateConfig
} from '@/utils/tsplGenerator';
import {
  generatePrecisionProTSCLabel,
  PRECISION_PRO_TSC_GAP_MM,
  PRECISION_PRO_TSC_HEIGHT_MM,
  PRECISION_PRO_TSC_WIDTH_MM,
} from '@/utils/labels/precisionProTSPL';
import type { FootwearFormDesign } from '@/utils/labels/precisionProFootwearDesign';
import {
  PRNTemplate,
  SAMPLE_PRN_TEMPLATES,
  detectPlaceholders,
  generatePRNBatch,
  parsePRNFile,
  LabelDataForPRN,
} from '@/utils/prnTemplateParser';
import { toast } from 'sonner';
import { LabelFieldConfig, LabelDesignConfig } from '@/types/labelTypes';
import { formatLabelSaleDiscPercent } from '@/utils/labelDesignerPlaceholders';

interface DirectPrintDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: Array<{
    productName: string;
    brand?: string;
    size?: string;
    color?: string;
    mrp?: number;
    salePrice?: number;
    /** Letters printed instead of the sale price (Settings → Purchase). */
    salePriceCode?: string;
    saleDiscPercent?: number | null;
    barcode?: string;
    billNumber?: string;
    purchaseCode?: string;
    supplierCode?: string;
    style?: string;
    category?: string;
    quantity: number;
  }>;
  labelSize: string;
  labelConfig?: LabelDesignConfig;
  businessName?: string;
  /** Footwear Box+Pair layout — used when labelSize is precision_pro_tsc. */
  footwearDesign?: FootwearFormDesign | null;
  prnTemplates?: PRNTemplate[];
  onSavePRNTemplate?: (template: PRNTemplate) => Promise<boolean>;
  onDeletePRNTemplate?: (name: string) => Promise<boolean>;
}

export const DirectPrintDialog = ({ 
  open, 
  onOpenChange, 
  items, 
  labelSize,
  labelConfig: templateConfig,
  businessName = '',
  footwearDesign = null,
  prnTemplates = [],
  onSavePRNTemplate,
  onDeletePRNTemplate,
}: DirectPrintDialogProps) => {
  const {
    isConnected,
    isConnecting,
    isQZAvailable,
    printers,
    selectedPrinter,
    error,
    connect,
    getPrinters,
    selectPrinter,
    printRaw,
  } = useQZTray();

  const {
    isSupported: isUsbSupported,
    isConnected: isUsbConnected,
    isConnecting: isUsbConnecting,
    isPrinting: isUsbPrinting,
    printerName: usbPrinterName,
    connect: connectUsb,
    disconnect: disconnectUsb,
    print: printUsb,
  } = useWebUsbPrint();

  const [printTransport, setPrintTransport] = useState<'qz' | 'usb'>('usb');
  const [isPrinting, setIsPrinting] = useState(false);
  const [printMode, setPrintMode] = useState<'template' | 'prn'>('template');
  const [selectedPRNTemplate, setSelectedPRNTemplate] = useState<string>('');
  const [customPRNContent, setCustomPRNContent] = useState('');
  const [newTemplateName, setNewTemplateName] = useState('');
  const [showAddTemplate, setShowAddTemplate] = useState(false);
  const [previewContent, setPreviewContent] = useState('');
  const [showPrinterSettings, setShowPrinterSettings] = useState(false);
  const [showZadigGuide, setShowZadigGuide] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Printer-specific settings (persisted per printer)
  interface PrinterConfig {
    dpi: number;
    speed: number;
    density: number;
    direction: 0 | 1;
    gapMode: 'gap' | 'continuous' | 'bline';
    topOffset: number; // mm - vertical offset to fix top clipping
    leftOffset: number; // mm - horizontal offset to fix right clipping
  }

  const defaultPrinterConfig: PrinterConfig = {
    dpi: 203,
    speed: 4,
    density: 8,
    direction: 1,
    gapMode: 'gap',
    topOffset: 0,
    leftOffset: 0,
  };

  // Auto-detect DPI from printer name
  const detectDPIFromPrinter = (printerName: string): number => {
    const name = printerName.toUpperCase();
    if (name.includes('D310') || name.includes('DA310') || name.includes('TDP-345')) return 300;
    if (name.includes('DA220') || name.includes('DA240') || name.includes('TE244') || name.includes('TDP-225') || name.includes('TTP-245')) return 203;
    return 203; // Default
  };

  const getPrinterConfigKey = (printer: string) => `qz_printer_config_${printer.replace(/[^a-zA-Z0-9]/g, '_')}`;

  const loadPrinterConfig = (printer: string): PrinterConfig => {
    try {
      const saved = localStorage.getItem(getPrinterConfigKey(printer));
      if (saved) return { ...defaultPrinterConfig, ...JSON.parse(saved) };
    } catch { /* ignore */ }
    return { ...defaultPrinterConfig, dpi: detectDPIFromPrinter(printer) };
  };

  const [printerConfig, setPrinterConfig] = useState<PrinterConfig>(defaultPrinterConfig);

  // Load config when printer changes
  const handleSelectPrinter = (printer: string) => {
    selectPrinter(printer);
    const config = loadPrinterConfig(printer);
    setPrinterConfig(config);
  };

  const updatePrinterConfig = (updates: Partial<PrinterConfig>) => {
    const newConfig = { ...printerConfig, ...updates };
    setPrinterConfig(newConfig);
    if (selectedPrinter) {
      localStorage.setItem(getPrinterConfigKey(selectedPrinter), JSON.stringify(newConfig));
    }
  };

  // All available PRN templates (sample + saved)
  const allPRNTemplates = [...SAMPLE_PRN_TEMPLATES, ...prnTemplates];

  // Parse label size to get dimensions, merged with printer config
  const getLabelConfig = (): TSPLLabelConfig => {
    const printerOverrides = {
      dpi: printerConfig.dpi,
      direction: printerConfig.direction,
      speed: printerConfig.speed,
      density: printerConfig.density,
      gapMode: printerConfig.gapMode,
      topOffset: printerConfig.topOffset,
      leftOffset: printerConfig.leftOffset,
    };

    if (labelSize === 'precision_pro_tsc') {
      return {
        width: PRECISION_PRO_TSC_WIDTH_MM,
        height: PRECISION_PRO_TSC_HEIGHT_MM,
        gap: PRECISION_PRO_TSC_GAP_MM,
        ...printerOverrides,
      };
    }

    const customMatch = labelSize.match(/custom[_]?(\d+)x(\d+)/i);
    if (customMatch) {
      return {
        width: parseInt(customMatch[1]),
        height: parseInt(customMatch[2]),
        gap: printerConfig.gapMode === 'gap' ? 2 : 0,
        dpi: printerConfig.dpi,
        direction: printerConfig.direction,
        speed: printerConfig.speed,
        density: printerConfig.density,
        gapMode: printerConfig.gapMode,
        topOffset: printerConfig.topOffset,
        leftOffset: printerConfig.leftOffset,
      };
    }
    
    const match = labelSize.match(/(\d+)x(\d+)/);
    if (match) {
      return {
        width: parseInt(match[1]),
        height: parseInt(match[2]),
        gap: printerConfig.gapMode === 'gap' ? 2 : 0,
        dpi: printerConfig.dpi,
        direction: printerConfig.direction,
        speed: printerConfig.speed,
        density: printerConfig.density,
        gapMode: printerConfig.gapMode,
        topOffset: printerConfig.topOffset,
        leftOffset: printerConfig.leftOffset,
      };
    }
    return { 
      ...TSPL_PRESETS['50x25'], 
      dpi: printerConfig.dpi,
      direction: printerConfig.direction,
      speed: printerConfig.speed,
      density: printerConfig.density,
      gapMode: printerConfig.gapMode,
      topOffset: printerConfig.topOffset,
      leftOffset: printerConfig.leftOffset,
    };
  };

  const [isFetchingPrinters, setIsFetchingPrinters] = useState(false);

  // Auto-fetch printers when dialog opens, with retry
  useEffect(() => {
    if (!open) return;
    if (printers.length > 0) return;

    let cancelled = false;
    const fetchWithRetry = async () => {
      setIsFetchingPrinters(true);
      // Always attempt connect + fetch regardless of isConnected state
      let list = await getPrinters();
      // Retry up to 3 times with delay if empty
      for (let i = 0; i < 3 && list.length === 0 && !cancelled; i++) {
        await new Promise(r => setTimeout(r, 800));
        if (cancelled) break;
        list = await getPrinters();
      }
      if (!cancelled) setIsFetchingPrinters(false);
    };
    fetchWithRetry();
    return () => { cancelled = true; };
  }, [open, printers.length, getPrinters]);

  const handleConnect = async () => {
    const connected = await connect();
    if (connected) {
      await getPrinters();
    }
  };

  const handleRefreshPrinters = async () => {
    setIsFetchingPrinters(true);
    let list = await getPrinters();

    for (let i = 0; i < 2 && list.length === 0; i++) {
      await new Promise(r => setTimeout(r, 800));
      list = await getPrinters();
    }

    setIsFetchingPrinters(false);

    if (list.length === 0) {
      toast.error('No printers detected. Make sure QZ Tray is running in the system tray.');
      return;
    }

    toast.success('Printer list refreshed');
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      setCustomPRNContent(content);
      
      const placeholders = detectPlaceholders(content);
      toast.success(`Template loaded with ${placeholders.length} placeholders: ${placeholders.join(', ')}`);
    };
    reader.readAsText(file);
    
    // Reset file input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSelectPRNTemplate = (templateName: string) => {
    setSelectedPRNTemplate(templateName);
    const template = allPRNTemplates.find(t => t.name === templateName);
    if (template) {
      setCustomPRNContent(template.content);
    }
  };

  const handleSaveTemplate = async () => {
    if (!newTemplateName.trim()) {
      toast.error('Please enter a template name');
      return;
    }
    if (!customPRNContent.trim()) {
      toast.error('Template content is empty');
      return;
    }

    const template: PRNTemplate = {
      name: newTemplateName.trim(),
      content: customPRNContent,
      placeholders: detectPlaceholders(customPRNContent),
    };

    if (onSavePRNTemplate) {
      const success = await onSavePRNTemplate(template);
      if (success) {
        toast.success('Template saved successfully');
        setNewTemplateName('');
        setShowAddTemplate(false);
      }
    } else {
      toast.error('Save function not available');
    }
  };

  const handleDeleteTemplate = async (name: string) => {
    if (onDeletePRNTemplate) {
      const success = await onDeletePRNTemplate(name);
      if (success) {
        toast.success('Template deleted');
        if (selectedPRNTemplate === name) {
          setSelectedPRNTemplate('');
          setCustomPRNContent('');
        }
      }
    }
  };

  const handlePreview = () => {
    if (!customPRNContent) {
      toast.error('No template content to preview');
      return;
    }
    
    // Preview with first item
    if (items.length > 0) {
      const firstItem = items[0];
      const data: LabelDataForPRN = {
        productName: firstItem.productName,
        brand: firstItem.brand,
        size: firstItem.size,
        color: firstItem.color,
        mrp: firstItem.mrp,
        salePrice: firstItem.salePrice,
        salePriceCode: firstItem.salePriceCode,
        saleDiscPercent: firstItem.saleDiscPercent,
        barcode: firstItem.barcode,
        billNumber: firstItem.billNumber,
        purchaseCode: firstItem.purchaseCode,
        supplierCode: firstItem.supplierCode,
        style: firstItem.style,
      };
      
      // Simple placeholder replacement for preview
      let preview = customPRNContent;
      preview = preview.replace(/\{BRAND\}/gi, data.brand || '[BRAND]');
      preview = preview.replace(/\{PRODUCT\}/gi, data.productName || '[PRODUCT]');
      preview = preview.replace(/\{PRODUCTNAME\}/gi, data.productName || '[PRODUCT]');
      preview = preview.replace(/\{SIZE\}/gi, data.size || '[SIZE]');
      preview = preview.replace(/\{COLOR\}/gi, data.color || '[COLOR]');
      preview = preview.replace(/\{STYLE\}/gi, data.style || '[STYLE]');
      preview = preview.replace(/\{MRP\}/gi, data.mrp ? `₹${data.mrp}` : '[MRP]');
      const previewPrice = data.salePriceCode != null ? data.salePriceCode : data.salePrice ? `₹${data.salePrice}` : '[PRICE]';
      preview = preview.replace(/\{PRICE\}/gi, previewPrice);
      preview = preview.replace(/\{SALEPRICE\}/gi, previewPrice);
      preview = preview.replace(/\{DISPERCENT\}/gi, formatLabelSaleDiscPercent(data.saleDiscPercent) || '[DISPERCENT]');
      preview = preview.replace(/\{BARCODE\}/gi, data.barcode || '[BARCODE]');
      preview = preview.replace(/\{BILLNO\}/gi, data.billNumber || '[BILLNO]');
      preview = preview.replace(/\{BILLNUMBER\}/gi, data.billNumber || '[BILLNO]');
      preview = preview.replace(/\{PURCHASECODE\}/gi, data.purchaseCode || '[PURCHASECODE]');
      preview = preview.replace(/\{SALECODE\}/gi, data.salePriceCode || '[SALECODE]');
      preview = preview.replace(/\{SUPPLIERCODE\}/gi, data.supplierCode || '[SUPPLIERCODE]');
      
      setPreviewContent(preview);
      toast.success('Preview generated with first item data');
    } else {
      setPreviewContent(customPRNContent);
    }
  };

  const handlePrint = async () => {
    setIsPrinting(true);
    try {
      let commandsToSend: string;

      if (printMode === 'prn') {
        if (!customPRNContent.trim()) {
          toast.error('No PRN template content. Select a template or upload a file.');
          setIsPrinting(false);
          return;
        }
        const labelItems = items.map(item => ({
          data: {
            productName: item.productName, brand: item.brand, size: item.size,
            color: item.color, mrp: item.mrp, salePrice: item.salePrice, salePriceCode: item.salePriceCode,
            saleDiscPercent: item.saleDiscPercent,
            barcode: item.barcode, billNumber: item.billNumber,
            purchaseCode: item.purchaseCode, supplierCode: item.supplierCode, style: item.style,
          } as LabelDataForPRN,
          quantity: item.quantity,
        }));
        commandsToSend = generatePRNBatch(customPRNContent, labelItems);
      } else if (labelSize === 'precision_pro_tsc') {
        commandsToSend = items
          .filter((item) => item.quantity > 0)
          .map((item) =>
            generatePrecisionProTSCLabel(
              {
                businessName,
                barcode: item.barcode || '',
                productName: item.productName || '',
                style: item.style || '',
                brand: item.brand || '',
                color: item.color || '',
                size: item.size || '',
                // Footwear prints MRP, falling back to the sale price: never the rate when it is coded.
                salePrice: item.salePriceCode != null ? 0 : item.salePrice ?? 0,
                mrp: item.mrp,
                category: item.category,
              },
              item.quantity,
              footwearDesign,
            ),
          )
          .join('\n');
      } else {
        const labelDimensions = getLabelConfig();
        const labelItems = items.map(item => ({
          data: {
            productName: item.productName, brand: item.brand, businessName,
            size: item.size, color: item.color, mrp: item.mrp, salePrice: item.salePrice, salePriceCode: item.salePriceCode,
            saleDiscPercent: item.saleDiscPercent,
            barcode: item.barcode, billNumber: item.billNumber,
            purchaseCode: item.purchaseCode, supplierCode: item.supplierCode, style: item.style,
          } as LabelData,
          quantity: item.quantity,
        }));
        if (templateConfig) {
          const tsplTemplate: TSPLTemplateConfig = {
            brand: templateConfig.brand, businessName: templateConfig.businessName,
            productName: templateConfig.productName, color: templateConfig.color,
            style: templateConfig.style, size: templateConfig.size,
            price: templateConfig.price, mrp: templateConfig.mrp,
            saleDiscPercent: templateConfig.saleDiscPercent,
            barcode: templateConfig.barcode, barcodeText: templateConfig.barcodeText,
            billNumber: templateConfig.billNumber, supplierCode: templateConfig.supplierCode,
            purchaseCode: templateConfig.purchaseCode,
            saleCode: templateConfig.saleCode,
            fieldOrder: templateConfig.fieldOrder as string[],
            barcodeHeight: templateConfig.barcodeHeight, barcodeWidth: templateConfig.barcodeWidth,
          };
          commandsToSend = generateTSPLBatchFromTemplate(labelDimensions, tsplTemplate, labelItems);
        } else {
          commandsToSend = generateTSPLBatch(labelDimensions, labelItems);
        }
      }

      let success: boolean;
      if (printTransport === 'usb') {
        success = await printUsb(commandsToSend);
      } else {
        if (!selectedPrinter) { toast.error('Please select a printer'); return; }
        success = await printRaw(commandsToSend);
      }

      if (success) onOpenChange(false);
    } catch (err) {
      console.error('Print error:', err);
      toast.error('Failed to print labels');
    } finally {
      setIsPrinting(false);
    }
  };

  const totalLabels = items.reduce((sum, item) => sum + item.quantity, 0);
  const labelDimensions = getLabelConfig();
  const detectedPlaceholders = detectPlaceholders(customPRNContent);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Printer className="h-5 w-5" />
            Direct Thermal Print
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-4 py-4">
          {/* Transport selector — USB Direct vs QZ Tray */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setPrintTransport('usb')}
                className={`flex flex-col items-center gap-1 p-3 rounded-lg border-2 text-sm font-medium transition-colors ${
                  printTransport === 'usb'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/50 text-muted-foreground hover:bg-muted'
                }`}
              >
                <Usb className="h-5 w-5" />
                USB Direct
                <span className="text-xs font-normal opacity-70">No install needed</span>
              </button>
              <button
                onClick={() => setPrintTransport('qz')}
                className={`flex flex-col items-center gap-1 p-3 rounded-lg border-2 text-sm font-medium transition-colors ${
                  printTransport === 'qz'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/50 text-muted-foreground hover:bg-muted'
                }`}
              >
                <Printer className="h-5 w-5" />
                QZ Tray
                <span className="text-xs font-normal opacity-70">Requires install</span>
              </button>
            </div>

            {/* USB Direct panel */}
            {printTransport === 'usb' && (
              <div className="p-3 rounded-lg border bg-card">
                {!isUsbSupported ? (
                  <div className="text-sm text-destructive">
                    USB Direct requires Chrome or Edge browser. Safari and Firefox are not supported.
                  </div>
                ) : isUsbConnected ? (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Usb className="h-4 w-4 text-green-500" />
                      <span className="text-sm font-medium">
                        {usbPrinterName || 'USB Printer'} — Connected
                      </span>
                    </div>
                    <Button size="sm" variant="outline" onClick={disconnectUsb}>
                      Disconnect
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">
                      Plug in your thermal printer via USB, then click Connect.
                      Works with TSC, Godex, Xprinter, HPRT printers.
                    </p>
                    <Button size="sm" onClick={async () => {
                      setShowZadigGuide(false);
                      await connectUsb();
                    }} disabled={isUsbConnecting}>
                      <Usb className="h-4 w-4 mr-1" />
                      {isUsbConnecting ? 'Connecting...' : 'Connect USB Printer'}
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* QZ Tray panel */}
            {printTransport === 'qz' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 bg-muted rounded-lg">
                  <div className="flex items-center gap-2">
                    {isConnected ? (
                      <Wifi className="h-4 w-4 text-green-500" />
                    ) : (
                      <WifiOff className="h-4 w-4 text-destructive" />
                    )}
                    <span className="text-sm font-medium">
                      QZ Tray {isConnected ? 'Connected' : 'Disconnected'}
                    </span>
                  </div>
                  {!isQZAvailable ? (
                    <Button size="sm" variant="outline" onClick={() => window.open('https://qz.io/download/', '_blank')}>
                      <Download className="h-4 w-4 mr-1" />
                      Install QZ Tray
                    </Button>
                  ) : !isConnected ? (
                    <Button size="sm" variant="outline" onClick={handleConnect} disabled={isConnecting}>
                      {isConnecting ? 'Connecting...' : 'Connect'}
                    </Button>
                  ) : null}
                </div>
                {!isQZAvailable && (
                  <div className="p-3 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg text-sm">
                    <p className="font-medium text-amber-800 dark:text-amber-200 mb-2">
                      QZ Tray requires Java and a separate install.
                    </p>
                    <p className="text-amber-700 dark:text-amber-300 mb-1">
                      Consider using USB Direct above — it requires no installation.
                    </p>
                    <Button size="sm" variant="link" className="p-0 h-auto text-amber-800 dark:text-amber-200"
                      onClick={() => window.open('https://qz.io/download/', '_blank')}>
                      <ExternalLink className="h-3 w-3 mr-1" />
                      Download QZ Tray
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Printer Selection — QZ Tray only */}
          {printTransport === 'qz' && isConnected && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Select Printer</Label>
                <Button size="sm" variant="ghost" onClick={handleRefreshPrinters}>
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
              
              <Select value={selectedPrinter || ''} onValueChange={handleSelectPrinter}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose a printer..." />
                </SelectTrigger>
                <SelectContent>
              {printers.length === 0 ? (
                    <div className="p-2 text-sm text-muted-foreground">
                      {isFetchingPrinters ? 'Searching for printers...' : 'No printers found'}
                    </div>
                  ) : (
                    printers.map(printer => (
                      <SelectItem key={printer} value={printer}>{printer}</SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Printer Settings (per-printer config) */}
          {printTransport === 'qz' && isConnected && selectedPrinter && (
            <div className="space-y-2">
              <button
                onClick={() => setShowPrinterSettings(!showPrinterSettings)}
                className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <Settings2 className="h-4 w-4" />
                Printer Settings
                <Badge variant="secondary" className="text-xs">{printerConfig.dpi} DPI</Badge>
              </button>
              
              {showPrinterSettings && (
                <div className="p-3 bg-muted rounded-lg space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    {/* DPI */}
                    <div className="space-y-1">
                      <Label className="text-xs">Printer DPI</Label>
                      <Select value={String(printerConfig.dpi)} onValueChange={(v) => updatePrinterConfig({ dpi: parseInt(v) })}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="203">203 DPI (TE244, DA240)</SelectItem>
                          <SelectItem value="300">300 DPI (D310, DA310)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    
                    {/* Direction */}
                    <div className="space-y-1">
                      <Label className="text-xs">Direction</Label>
                      <Select value={String(printerConfig.direction)} onValueChange={(v) => updatePrinterConfig({ direction: parseInt(v) as 0 | 1 })}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="0">Direction 0</SelectItem>
                          <SelectItem value="1">Direction 1</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    
                    {/* Gap Mode */}
                    <div className="space-y-1">
                      <Label className="text-xs">Gap Mode</Label>
                      <Select value={printerConfig.gapMode} onValueChange={(v) => updatePrinterConfig({ gapMode: v as 'gap' | 'continuous' | 'bline' })}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="gap">Gap (Die-cut)</SelectItem>
                          <SelectItem value="continuous">Continuous</SelectItem>
                          <SelectItem value="bline">Black Mark</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  
                  {/* Speed */}
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <Label className="text-xs">Speed</Label>
                      <span className="text-xs text-muted-foreground">{printerConfig.speed}</span>
                    </div>
                    <Slider
                      value={[printerConfig.speed]}
                      onValueChange={([v]) => updatePrinterConfig({ speed: v })}
                      min={1}
                      max={6}
                      step={1}
                      className="py-1"
                    />
                  </div>
                  
                  {/* Density */}
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <Label className="text-xs">Density (Darkness)</Label>
                      <span className="text-xs text-muted-foreground">{printerConfig.density}</span>
                    </div>
                    <Slider
                      value={[printerConfig.density]}
                      onValueChange={([v]) => updatePrinterConfig({ density: v })}
                      min={1}
                      max={15}
                      step={1}
                      className="py-1"
                    />
                  </div>
                  
                  {/* Top Offset */}
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <Label className="text-xs">Top Offset (mm)</Label>
                      <span className="text-xs text-muted-foreground">{printerConfig.topOffset}mm</span>
                    </div>
                    <Slider
                      value={[printerConfig.topOffset]}
                      onValueChange={([v]) => updatePrinterConfig({ topOffset: v })}
                      min={-5}
                      max={10}
                      step={0.5}
                      className="py-1"
                    />
                  </div>
                  
                  {/* Left Offset */}
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <Label className="text-xs">Left Offset (mm)</Label>
                      <span className="text-xs text-muted-foreground">{printerConfig.leftOffset}mm</span>
                    </div>
                    <Slider
                      value={[printerConfig.leftOffset]}
                      onValueChange={([v]) => updatePrinterConfig({ leftOffset: v })}
                      min={-5}
                      max={10}
                      step={0.5}
                      className="py-1"
                    />
                  </div>
                  
                  <p className="text-xs text-muted-foreground">
                    Settings saved per printer. Adjust Top/Left Offset if labels shift on print.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Print Mode Tabs */}
          {isConnected && (
            <Tabs value={printMode} onValueChange={(v) => setPrintMode(v as 'template' | 'prn')}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="template">Template Mode</TabsTrigger>
                <TabsTrigger value="prn">PRN File Mode</TabsTrigger>
              </TabsList>

              <TabsContent value="template" className="space-y-3 mt-3">
                <div className="p-3 bg-muted rounded-lg space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>Label Size:</span>
                    <Badge variant="secondary">{labelDimensions.width}×{labelDimensions.height}mm</Badge>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>Template:</span>
                    <Badge variant="outline">
                      {labelSize === 'precision_pro_tsc'
                        ? 'Precision Pro TSC (Box + Pair)'
                        : templateConfig
                          ? 'Custom Design'
                          : 'Default'}
                    </Badge>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>Total Products:</span>
                    <span className="font-medium">{items.length}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>{labelSize === 'precision_pro_tsc' ? 'Print forms:' : 'Total Labels:'}</span>
                    <span className="font-medium">{totalLabels}</span>
                  </div>
                  {labelSize === 'precision_pro_tsc' && (
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>Stickers (×3):</span>
                      <span className="font-medium">{totalLabels * 3}</span>
                    </div>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {labelSize === 'precision_pro_tsc'
                    ? 'Each form prints 1 box + 2 pair stickers via fixed Precision Pro TSPL.'
                    : 'Uses the Interactive Label Designer template to generate TSPL commands.'}
                </p>
              </TabsContent>

              <TabsContent value="prn" className="space-y-3 mt-3">
                {/* PRN Template Selection */}
                <div className="space-y-2">
                  <Label>Select PRN Template</Label>
                  <div className="flex gap-2">
                    <Select value={selectedPRNTemplate} onValueChange={handleSelectPRNTemplate}>
                      <SelectTrigger className="flex-1">
                        <SelectValue placeholder="Choose a template..." />
                      </SelectTrigger>
                      <SelectContent>
                        <div className="px-2 py-1 text-xs text-muted-foreground font-medium">Sample Templates</div>
                        {SAMPLE_PRN_TEMPLATES.map(template => (
                          <SelectItem key={template.name} value={template.name}>
                            <div className="flex flex-col">
                              <span>{template.name}</span>
                              <span className="text-xs text-muted-foreground">{template.description}</span>
                            </div>
                          </SelectItem>
                        ))}
                        {prnTemplates.length > 0 && (
                          <>
                            <div className="px-2 py-1 text-xs text-muted-foreground font-medium mt-2">Saved Templates</div>
                            {prnTemplates.map(template => (
                              <SelectItem key={template.name} value={template.name}>
                                {template.name}
                              </SelectItem>
                            ))}
                          </>
                        )}
                      </SelectContent>
                    </Select>
                    
                    <input
                      type="file"
                      ref={fileInputRef}
                      accept=".prn,.bas,.txt"
                      className="hidden"
                      onChange={handleFileUpload}
                    />
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => fileInputRef.current?.click()}
                      title="Upload PRN file"
                    >
                      <Upload className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                {/* Template Content Editor */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Template Content (TSPL/PRN)</Label>
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={handlePreview}>
                        <Eye className="h-4 w-4 mr-1" />
                        Preview
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setShowAddTemplate(!showAddTemplate)}>
                        <Plus className="h-4 w-4 mr-1" />
                        Save As
                      </Button>
                    </div>
                  </div>
                  
                  <Textarea
                    value={customPRNContent}
                    onChange={(e) => setCustomPRNContent(e.target.value)}
                    placeholder={`Paste your PRN/TSPL template here or select from above...

Example:
SIZE 50 mm, 25 mm
GAP 2 mm, 0 mm
DIRECTION 1
CLS
TEXT 4,2,"2",0,1,1,"{BRAND}"
TEXT 4,18,"1",0,1,1,"{PRODUCT}"
BARCODE 30,48,"128",40,0,0,2,2,"{BARCODE}"
PRINT 1,1`}
                    className="font-mono text-xs h-32"
                  />
                </div>

                {/* Detected Placeholders */}
                {detectedPlaceholders.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    <span className="text-xs text-muted-foreground">Placeholders:</span>
                    {detectedPlaceholders.map(p => (
                      <Badge key={p} variant="secondary" className="text-xs">{p}</Badge>
                    ))}
                  </div>
                )}

                {/* Save Template Form */}
                {showAddTemplate && (
                  <div className="flex gap-2 p-2 bg-muted rounded-lg">
                    <Input
                      placeholder="Template name..."
                      value={newTemplateName}
                      onChange={(e) => setNewTemplateName(e.target.value)}
                      className="flex-1"
                    />
                    <Button size="sm" onClick={handleSaveTemplate}>Save</Button>
                    <Button size="sm" variant="ghost" onClick={() => setShowAddTemplate(false)}>Cancel</Button>
                  </div>
                )}

                {/* Preview Output */}
                {previewContent && (
                  <div className="space-y-2">
                    <Label className="text-xs">Preview (First Label)</Label>
                    <ScrollArea className="h-24 border rounded-md p-2 bg-background">
                      <pre className="text-xs font-mono whitespace-pre-wrap">{previewContent}</pre>
                    </ScrollArea>
                  </div>
                )}

                {/* Summary */}
                <div className="p-3 bg-muted rounded-lg space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>Mode:</span>
                    <Badge variant="outline">PRN File</Badge>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>Total Products:</span>
                    <span className="font-medium">{items.length}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>Total Labels:</span>
                    <span className="font-medium">{totalLabels}</span>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground">
                  PRN mode sends exact template commands with placeholders replaced by product data. 
                  Design in BarTender/TSC software for pixel-perfect alignment.
                </p>
              </TabsContent>
            </Tabs>
          )}

          {/* Error Display */}
          {error && !(
            error.toLowerCase().includes('access denied') ||
            error.toLowerCase().includes('failed to execute') ||
            error.toLowerCase().includes('usbdevice')
          ) && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-sm text-destructive">
              {error}
            </div>
          )}

          {/* Zadig setup guide — shown when Windows driver blocks WebUSB */}
          {(showZadigGuide || (error && (
            error.toLowerCase().includes('access denied') ||
            error.toLowerCase().includes('failed to execute') ||
            error.toLowerCase().includes('usbdevice')
          ))) && (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-lg space-y-3">
              <div className="flex items-start gap-2">
                <span className="text-xl">🔧</span>
                <div>
                  <p className="font-semibold text-amber-900 dark:text-amber-200 text-sm">
                    One-time setup needed — Windows driver is blocking USB access
                  </p>
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                    Your label printer has a Windows driver installed. Replace it with WinUSB using Zadig (free, 2 minutes, one time only).
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 uppercase tracking-wide">Steps:</p>
                <div className="space-y-1.5 text-xs text-amber-800 dark:text-amber-300">
                  {[
                    { step: '1', title: 'Download Zadig', desc: ' — free, no install needed', link: true },
                    { step: '2', title: 'Plug in your label printer', desc: ' via USB, then run Zadig.exe' },
                    { step: '3', title: 'In Zadig: Options → List All Devices', desc: '' },
                    { step: '4', title: 'Select your label printer', desc: ' from the dropdown (TSC / Godex / Xprinter)' },
                    { step: '5', title: 'Set the driver to WinUSB', desc: ' using the arrow buttons' },
                    { step: '6', title: 'Click "Replace Driver"', desc: ' — wait 30 seconds for it to finish' },
                    { step: '7', title: 'Unplug and replug the printer', desc: ', then click Connect again here' },
                  ].map(s => (
                    <div key={s.step} className="flex gap-2">
                      <span className="font-bold bg-amber-200 dark:bg-amber-800 rounded-full w-5 h-5 flex items-center justify-center flex-shrink-0 text-amber-900 dark:text-amber-100">{s.step}</span>
                      <div>
                        <span className="font-medium">{s.title}</span>
                        <span className="text-amber-700 dark:text-amber-400">{s.desc}</span>
                        {s.link && (
                          <>
                            <br />
                            <button
                              onClick={() => window.open('https://zadig.akeo.ie/', '_blank')}
                              className="text-blue-600 dark:text-blue-400 underline hover:text-blue-800 font-medium"
                            >
                              zadig.akeo.ie → click "Zadig 2.x (exe)"
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-2 bg-amber-100 dark:bg-amber-900/50 rounded text-xs text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-700">
                <strong>Note:</strong> After this setup, your label printer will only work through Ezzy ERP — not through Windows directly. This is fine since you print labels only from here. To undo: Device Manager → find printer → Update driver → "Search automatically".
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => window.open('https://zadig.akeo.ie/', '_blank')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-amber-600 hover:bg-amber-700 text-white transition-colors"
                >
                  ↗ Open Zadig Website
                </button>
                <button
                  onClick={async () => {
                    setShowZadigGuide(false);
                    await connectUsb();
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-amber-400 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
                >
                  ↺ Try Connect Again
                </button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-shrink-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button 
            onClick={handlePrint}
            disabled={
              (printTransport === 'usb' ? !isUsbConnected : (!isConnected || !selectedPrinter)) 
              || isPrinting || isUsbPrinting || items.length === 0
            }
          >
            {isPrinting || isUsbPrinting ? (
              <>
                <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                Printing...
              </>
            ) : (
              <>
                <Printer className="h-4 w-4 mr-2" />
                {printTransport === 'usb' ? '⚡ USB Print' : 'Print'}{' '}
                {labelSize === 'precision_pro_tsc'
                  ? `${totalLabels} form${totalLabels === 1 ? '' : 's'}`
                  : `${totalLabels} Labels`}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
